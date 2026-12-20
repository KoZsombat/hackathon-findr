import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCatalogStore } from "./cache";
import type { RawOpportunity, SourceName } from "./normalize";
import type { FetchContext, SourceAdapter, SourceFetchResult } from "./sources/registry";

const nowStart = new Date("2026-12-20T12:00:00.000Z");

function opportunity(overrides: Partial<RawOpportunity> = {}): RawOpportunity {
  return {
    source: "devpost",
    sourceUrl: "https://devpost.com/api/hackathons",
    title: "Future Online Hack",
    url: "https://future.example",
    format: "online",
    startsAt: "2027-01-10T09:00:00.000Z",
    endsAt: "2027-01-12T18:00:00.000Z",
    ...overrides,
  };
}

function adapter(
  name: SourceName,
  handler: (ctx: FetchContext) => Promise<SourceFetchResult>,
  counter?: { calls: number },
): SourceAdapter {
  return {
    name,
    async fetch(ctx) {
      if (counter) counter.calls++;
      return handler(ctx);
    },
  };
}

function ok(source: SourceName, items: RawOpportunity[], ctx: FetchContext): SourceFetchResult {
  return { source, state: "ok", items, fetchedAt: ctx.now.toISOString() };
}

function error(source: SourceName, message: string, ctx: FetchContext): SourceFetchResult {
  return { source, state: "error", items: [], fetchedAt: ctx.now.toISOString(), error: message };
}

describe("createCatalogStore", () => {
  test("normalizes, partitions, records source status and writes a snapshot", async () => {
    const dir = await mkdtemp(join(tmpdir(), "findr-cache-"));
    const snapshotPath = join(dir, "opportunities.json");
    const devpost = adapter("devpost", async (ctx) =>
      ok(
        "devpost",
        [
          opportunity(),
          opportunity({
            title: "Need Details",
            url: "https://details.example",
            source: "university",
            startsAt: undefined,
            endsAt: undefined,
          }),
        ],
        ctx,
      ),
    );
    const mlh = adapter("mlh", async (ctx) =>
      ok(
        "mlh",
        [
          opportunity({
            source: "mlh",
            sourceUrl: "https://www.mlh.com/seasons/2027/events",
            title: "Fly Out Hack",
            url: "https://flyout.example",
            format: "in-person",
            country: "CA",
            location: "Toronto, Ontario",
          }),
        ],
        ctx,
      ),
    );

    const store = createCatalogStore({
      adapters: [devpost, mlh],
      snapshotPath,
      now: () => nowStart,
    });
    const catalog = await store.get();

    expect(catalog.stale).toBe(false);
    expect(catalog.items.map((item) => item.title).sort()).toEqual([
      "Fly Out Hack",
      "Future Online Hack",
    ]);
    expect(catalog.needsVerification.map((item) => item.title)).toEqual(["Need Details"]);
    expect(catalog.sources).toHaveLength(2);
    expect(catalog.sources[0]).toMatchObject({ name: "devpost", state: "ok", itemCount: 2 });
    expect(catalog.sources[1]).toMatchObject({ name: "mlh", state: "ok", itemCount: 1 });

    const saved = JSON.parse(await readFile(snapshotPath, "utf8"));
    expect(saved.items).toHaveLength(2);
    expect(saved.sources[0].state).toBe("ok");
  });

  test("coalesces concurrent get() calls into one upstream fetch", async () => {
    const dir = await mkdtemp(join(tmpdir(), "findr-cache-"));
    const { promise: gate, resolve: release } = Promise.withResolvers<void>();
    const counter = { calls: 0 };
    const slow = adapter(
      "hackclub",
      async (ctx) => {
        await gate;
        return ok(
          "hackclub",
          [
            opportunity({
              source: "hackclub",
              sourceUrl: "https://hackathons.hackclub.com/api/events/all/",
              url: "https://hack.example",
            }),
          ],
          ctx,
        );
      },
      counter,
    );
    const store = createCatalogStore({
      adapters: [slow],
      snapshotPath: join(dir, "opportunities.json"),
      now: () => nowStart,
    });

    const first = store.get();
    const second = store.get();
    release();
    const [a, b] = await Promise.all([first, second]);

    expect(counter.calls).toBe(1);
    expect(a.items).toHaveLength(1);
    expect(b.items).toHaveLength(1);
  });

  test("respects TTL and refresh cooldown with an injectable clock", async () => {
    const dir = await mkdtemp(join(tmpdir(), "findr-cache-"));
    let now = new Date(nowStart);
    const counter = { calls: 0 };
    const devpost = adapter("devpost", async (ctx) => ok("devpost", [opportunity()], ctx), counter);
    const store = createCatalogStore({
      adapters: [devpost],
      snapshotPath: join(dir, "opportunities.json"),
      now: () => now,
    });

    await store.get();
    await store.get();
    expect(counter.calls).toBe(1);

    now = new Date(now.getTime() + 30_000);
    const early = await store.refresh();
    expect(early.cooldown).toBe(true);
    expect(early.retryAfterSeconds).toBe(30);
    expect(counter.calls).toBe(1);

    now = new Date(now.getTime() + 31_000);
    const later = await store.refresh();
    expect(later.cooldown).toBe(false);
    expect(counter.calls).toBe(2);
  });

  test("serves the real snapshot as stale when all sources fail", async () => {
    const dir = await mkdtemp(join(tmpdir(), "findr-cache-"));
    const snapshotPath = join(dir, "opportunities.json");
    const first = createCatalogStore({
      adapters: [adapter("devpost", async (ctx) => ok("devpost", [opportunity()], ctx))],
      snapshotPath,
      now: () => nowStart,
    });
    await first.get();

    const failing = createCatalogStore({
      adapters: [adapter("devpost", async (ctx) => error("devpost", "HTTP 503", ctx))],
      snapshotPath,
      now: () => new Date(nowStart.getTime() + 20 * 60_000),
    });
    const catalog = await failing.get();

    expect(catalog.stale).toBe(true);
    expect(catalog.items).toHaveLength(1);
    expect(catalog.sources[0]).toMatchObject({
      name: "devpost",
      state: "stale",
      itemCount: 1,
      error: "HTTP 503",
    });
    expect(catalog.sources[0]?.lastSuccessAt).toBe(nowStart.toISOString());
  });

  test("keeps snapshot items for a failed source while another source succeeds", async () => {
    const dir = await mkdtemp(join(tmpdir(), "findr-cache-"));
    const snapshotPath = join(dir, "opportunities.json");
    const now2 = new Date(nowStart.getTime() + 20 * 60_000);
    const first = createCatalogStore({
      adapters: [
        adapter("devpost", async (ctx) => ok("devpost", [opportunity({ title: "Old" })], ctx)),
        adapter("mlh", async (ctx) =>
          ok(
            "mlh",
            [
              opportunity({
                source: "mlh",
                title: "Old MLH",
                url: "https://old-mlh.example",
                format: "in-person",
                country: "CA",
              }),
            ],
            ctx,
          ),
        ),
      ],
      snapshotPath,
      now: () => nowStart,
    });
    await first.get();

    const second = createCatalogStore({
      adapters: [
        adapter("devpost", async (ctx) => error("devpost", "timeout", ctx)),
        adapter("mlh", async (ctx) =>
          ok(
            "mlh",
            [
              opportunity({
                source: "mlh",
                title: "New MLH",
                url: "https://new-mlh.example",
                format: "in-person",
                country: "CA",
              }),
            ],
            ctx,
          ),
        ),
      ],
      snapshotPath,
      now: () => now2,
    });
    const catalog = await second.get();

    expect(catalog.stale).toBe(true);
    expect(catalog.items.map((item) => item.title).sort()).toEqual(["New MLH", "Old"]);
    expect(catalog.sources.find((s) => s.name === "devpost")?.state).toBe("stale");
    expect(catalog.sources.find((s) => s.name === "mlh")?.state).toBe("ok");
  });

  test("returns an empty error catalog when sources fail and no snapshot exists", async () => {
    const dir = await mkdtemp(join(tmpdir(), "findr-cache-"));
    const store = createCatalogStore({
      adapters: [adapter("devpost", async (ctx) => error("devpost", "offline", ctx))],
      snapshotPath: join(dir, "missing.json"),
      now: () => nowStart,
    });
    const catalog = await store.get();
    expect(catalog.stale).toBe(true);
    expect(catalog.items).toEqual([]);
    expect(catalog.sources[0]?.state).toBe("error");
  });

  test("ignores a malformed snapshot file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "findr-cache-"));
    const snapshotPath = join(dir, "opportunities.json");
    await writeFile(snapshotPath, "{not-json", "utf8");
    const store = createCatalogStore({
      adapters: [adapter("devpost", async (ctx) => ok("devpost", [opportunity()], ctx))],
      snapshotPath,
      now: () => nowStart,
    });
    const catalog = await store.get();
    expect(catalog.stale).toBe(false);
    expect(catalog.items).toHaveLength(1);
  });
});
