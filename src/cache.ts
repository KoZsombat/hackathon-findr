import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  normalizeAndDedupe,
  type Opportunity,
  partitionCatalog,
  type SourceName,
} from "./normalize";
import { errorMessage } from "./sources/http";
import type {
  FetchContext,
  FetchLike,
  SourceAdapter,
  SourceFetchResult,
  SourceStatus,
} from "./sources/registry";

export interface Catalog {
  generatedAt: string;
  stale: boolean;
  items: Opportunity[];
  needsVerification: Opportunity[];
  sources: SourceStatus[];
}

export interface CatalogStore {
  get(): Promise<Catalog>;
  refresh(): Promise<{ catalog: Catalog; cooldown: boolean; retryAfterSeconds?: number }>;
  readonly lastRefreshAt?: string;
}

export interface CatalogStoreDeps {
  adapters: SourceAdapter[];
  snapshotPath: string;
  fetchImpl?: FetchLike;
  now?: () => Date;
  ttlMs?: number;
  refreshCooldownMs?: number;
  timeoutMs?: number;
}

function isCatalog(value: unknown): value is Catalog {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<Catalog>;
  return (
    typeof candidate.generatedAt === "string" &&
    Array.isArray(candidate.items) &&
    Array.isArray(candidate.needsVerification) &&
    Array.isArray(candidate.sources)
  );
}

function mergeOpportunities(live: Opportunity[], fallback: Opportunity[]): Opportunity[] {
  const byId = new Map(live.map((item) => [item.id, item]));
  for (const item of fallback) {
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, { ...item, sources: [...item.sources] });
      continue;
    }
    for (const source of item.sources) {
      if (!existing.sources.some((s) => s.name === source.name && s.url === source.url)) {
        existing.sources.push(source);
      }
    }
  }
  return [...byId.values()];
}

function snapshotItemsForSource(snapshot: Catalog | undefined, source: SourceName): Opportunity[] {
  if (!snapshot) return [];
  return [...snapshot.items, ...snapshot.needsVerification].filter((item) =>
    item.sources.some((s) => s.name === source),
  );
}

export function createCatalogStore(deps: CatalogStoreDeps): CatalogStore {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? (() => new Date());
  const ttlMs = deps.ttlMs ?? 15 * 60_000;
  const refreshCooldownMs = deps.refreshCooldownMs ?? 60_000;
  const timeoutMs = deps.timeoutMs ?? 10_000;

  let catalog: Catalog | undefined;
  let snapshot: Catalog | undefined;
  let snapshotLoaded = false;
  let snapshotLoading: Promise<void> | undefined;
  let inFlight: Promise<Catalog> | undefined;
  let lastAttemptMs: number | undefined;

  async function loadSnapshot(): Promise<void> {
    if (snapshotLoaded) return;
    if (snapshotLoading) return snapshotLoading;
    snapshotLoading = (async () => {
      try {
        const raw = await readFile(deps.snapshotPath, "utf8");
        const parsed: unknown = JSON.parse(raw);
        if (isCatalog(parsed)) snapshot = { ...parsed, stale: false };
      } catch {
        // Missing or malformed snapshots are ignored; live sources remain the source of truth.
      } finally {
        snapshotLoaded = true;
      }
    })();
    try {
      await snapshotLoading;
    } finally {
      snapshotLoading = undefined;
    }
  }

  async function persist(next: Catalog): Promise<void> {
    try {
      await mkdir(dirname(deps.snapshotPath), { recursive: true });
      await writeFile(deps.snapshotPath, JSON.stringify(next, null, 2), "utf8");
    } catch {
      // A failed snapshot write must not fail the live catalog response.
    }
  }

  async function runAdapter(adapter: SourceAdapter, ctx: FetchContext): Promise<SourceFetchResult> {
    try {
      return await adapter.fetch(ctx);
    } catch (error) {
      return {
        source: adapter.name,
        state: "error",
        items: [],
        fetchedAt: ctx.now.toISOString(),
        error: errorMessage(error),
      };
    }
  }

  async function buildCatalog(results: SourceFetchResult[], nowDate: Date): Promise<Catalog> {
    const liveRaw = results
      .filter((result) => result.state === "ok")
      .flatMap((result) => result.items);
    const liveItems = normalizeAndDedupe(liveRaw, { now: nowDate });

    const failedSources = results.filter((result) => result.state === "error");
    const fallback: Opportunity[] = [];
    for (const failed of failedSources) {
      fallback.push(...snapshotItemsForSource(snapshot, failed.source));
    }
    const combined = mergeOpportunities(liveItems, fallback);
    const { confirmed, needsVerification } = partitionCatalog(combined, nowDate);

    const statuses: SourceStatus[] = results.map((result) => {
      if (result.state === "ok") {
        return {
          name: result.source,
          state: "ok",
          itemCount: result.items.length,
          fetchedAt: result.fetchedAt,
          lastSuccessAt: result.fetchedAt,
          ...(result.note ? { note: result.note } : {}),
        };
      }
      if (result.state === "disabled") {
        return {
          name: result.source,
          state: "disabled",
          itemCount: 0,
          fetchedAt: result.fetchedAt,
          ...(result.note ? { note: result.note } : {}),
        };
      }

      const snapshotStatus = snapshot?.sources.find((source) => source.name === result.source);
      const fallbackCount = snapshotItemsForSource(snapshot, result.source).length;
      if (fallbackCount > 0) {
        return {
          name: result.source,
          state: "stale",
          itemCount: snapshotStatus?.itemCount ?? fallbackCount,
          fetchedAt: snapshotStatus?.fetchedAt,
          lastSuccessAt:
            snapshotStatus?.lastSuccessAt ?? snapshotStatus?.fetchedAt ?? snapshot?.generatedAt,
          error: result.error,
          ...(result.note ? { note: result.note } : {}),
        };
      }
      return {
        name: result.source,
        state: "error",
        itemCount: 0,
        fetchedAt: result.fetchedAt,
        error: result.error,
        ...(result.note ? { note: result.note } : {}),
      };
    });

    const okCount = statuses.filter((status) => status.state === "ok").length;
    const errorCount = statuses.filter((status) => status.state === "error").length;
    const stale =
      statuses.some((status) => status.state === "stale") || (okCount === 0 && errorCount > 0);

    return {
      generatedAt: nowDate.toISOString(),
      stale,
      items: confirmed,
      needsVerification,
      sources: statuses,
    };
  }

  function runFetch(): Promise<Catalog> {
    if (inFlight) return inFlight;
    const nowDate = now();
    lastAttemptMs = nowDate.getTime();
    inFlight = (async () => {
      await loadSnapshot();
      const ctx: FetchContext = { fetchImpl, now: nowDate, timeoutMs };
      const results = await Promise.all(deps.adapters.map((adapter) => runAdapter(adapter, ctx)));
      const next = await buildCatalog(results, nowDate);
      catalog = next;
      if (results.some((result) => result.state === "ok")) {
        snapshot = next;
        await persist(next);
      }
      return next;
    })();
    return inFlight.finally(() => {
      inFlight = undefined;
    });
  }

  return {
    async get() {
      const nowMs = now().getTime();
      if (catalog && lastAttemptMs !== undefined && nowMs - lastAttemptMs < ttlMs) {
        return catalog;
      }
      if (inFlight) return inFlight;
      return runFetch();
    },

    async refresh() {
      const nowMs = now().getTime();
      if (lastAttemptMs !== undefined) {
        const remaining = refreshCooldownMs - (nowMs - lastAttemptMs);
        if (remaining > 0) {
          const current = catalog ?? (await this.get());
          return {
            catalog: current,
            cooldown: true,
            retryAfterSeconds: Math.ceil(remaining / 1000),
          };
        }
      }
      const next = await runFetch();
      return { catalog: next, cooldown: false };
    },

    get lastRefreshAt() {
      return lastAttemptMs === undefined ? undefined : new Date(lastAttemptMs).toISOString();
    },
  };
}
