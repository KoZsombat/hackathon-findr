import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "bun";
import { type Catalog, createCatalogStore } from "../src/cache";
import type { Opportunity } from "../src/normalize";
import { createApp } from "../src/server";
import { errorMessage } from "../src/sources/http";
import {
  defaultAdapters,
  type FetchContext,
  type SourceAdapter,
  type SourceFetchResult,
} from "../src/sources/registry";

const ROOT = join(import.meta.dir, "..");
const EVIDENCE_DIR = process.env.FINDR_EVIDENCE_DIR ?? join(ROOT, "docs/evidence/hackathon-findr");
const LOG_PATH = join(EVIDENCE_DIR, "acceptance.log");
const EXPECTED_SOURCES = [
  "devpost",
  "mlh",
  "hackclub",
  "taikai",
  "hackathonhub",
  "university",
  "search",
] as const;
const VALID_SOURCE_STATES = new Set(["ok", "error", "disabled"]);

const lines: string[] = [];
let server: Server<undefined> | undefined;
let tempDir: string | undefined;

function record(ok: boolean, label: string, detail?: string): void {
  const line = `${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`;
  if (ok) console.log(line);
  else console.error(line);
  lines.push(line);
  if (!ok) throw new Error(`acceptance check failed: ${label}${detail ? ` (${detail})` : ""}`);
}

function isHttpUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function validOpportunity(item: Opportunity): boolean {
  return (
    /^op_[a-f0-9]{12}$/.test(item.id) &&
    Boolean(item.title.trim()) &&
    isHttpUrl(item.url) &&
    isHttpUrl(item.sourceUrl) &&
    Array.isArray(item.sources) &&
    item.sources.length > 0 &&
    item.sources.every(
      (source) =>
        (EXPECTED_SOURCES as readonly string[]).includes(source.name) && isHttpUrl(source.url),
    ) &&
    ["online", "flyout", "hungary"].includes(item.track) &&
    ["online", "in-person", "hybrid"].includes(item.format) &&
    typeof item.fetchedAt === "string" &&
    typeof item.lastCheckedAt === "string" &&
    Boolean(item.verification)
  );
}

function trackCounts(items: Opportunity[]): { online: number; flyout: number; hungary: number } {
  return {
    online: items.filter((item) => item.track === "online").length,
    flyout: items.filter((item) => item.track === "flyout").length,
    hungary: items.filter((item) => item.track === "hungary").length,
  };
}

async function main(): Promise<void> {
  tempDir = await mkdtemp(join(tmpdir(), "findr-accept-"));
  const snapshotPath = join(tempDir, "opportunities.json");
  const store = createCatalogStore({
    adapters: defaultAdapters({ env: process.env }),
    snapshotPath,
    timeoutMs: 10_000,
  });

  const startedAt = Date.now();
  const catalog = await store.get();
  const wallMs = Date.now() - startedAt;
  const counts = trackCounts(catalog.items);

  record(
    catalog.items.length > 0,
    "live catalog returns confirmed opportunities",
    `${catalog.items.length} confirmed, ${catalog.needsVerification.length} needs verification in ${wallMs}ms`,
  );
  record(
    catalog.stale === false,
    "first live build is fresh, not stale",
    `generatedAt ${catalog.generatedAt}`,
  );
  record(
    catalog.sources.length === EXPECTED_SOURCES.length &&
      EXPECTED_SOURCES.every((name) => catalog.sources.some((source) => source.name === name)),
    "all registered sources report status",
    catalog.sources
      .map((source) => `${source.name}:${source.state}:${source.itemCount}`)
      .join(", "),
  );
  record(
    catalog.sources.every(
      (source) =>
        VALID_SOURCE_STATES.has(source.state) &&
        Number.isInteger(source.itemCount) &&
        source.itemCount >= 0 &&
        typeof source.fetchedAt === "string",
    ),
    "source statuses carry valid state, counts and fetchedAt",
    catalog.sources.map((source) => `${source.name}:${source.state}`).join(", "),
  );
  record(
    catalog.sources.some((source) => source.state === "ok"),
    "at least one live source succeeded",
    catalog.sources
      .filter((source) => source.state === "ok")
      .map((source) => source.name)
      .join(", "),
  );
  record(
    counts.online > 0 && counts.flyout > 0,
    "confirmed catalog covers Online and Fly-out tracks",
    `online=${counts.online}, flyout=${counts.flyout}, hungary=${counts.hungary}`,
  );
  record(
    catalog.items.every(validOpportunity),
    "confirmed opportunities are source-linked with valid fields",
    `${catalog.items.length} item(s)`,
  );
  record(
    catalog.needsVerification.every(
      (item) =>
        item.verification === "unverified" && isHttpUrl(item.url) && item.sources.length > 0,
    ),
    "needs-verification leads stay unverified and source-linked",
    `${catalog.needsVerification.length} lead(s)`,
  );

  await mkdir(EVIDENCE_DIR, { recursive: true });
  await writeFile(
    join(EVIDENCE_DIR, "api-opportunities.json"),
    `${JSON.stringify(catalog, null, 2)}\n`,
  );
  const searchStatus = catalog.sources.find((source) => source.name === "search");
  const sourceSummary = {
    generatedAt: catalog.generatedAt,
    checkedAt: new Date().toISOString(),
    stale: catalog.stale,
    counts: {
      confirmed: catalog.items.length,
      needsVerification: catalog.needsVerification.length,
      ...counts,
    },
    hungaryState: {
      count: counts.hungary,
      empty: counts.hungary === 0,
      emptyMessage: counts.hungary === 0 ? "No confirmed Hungarian hackathons yet" : null,
    },
    search: {
      state: searchStatus?.state ?? "missing",
      disabled: searchStatus?.state === "disabled",
      note: searchStatus?.note ?? null,
    },
    sources: catalog.sources,
    api: "/api/opportunities",
  };
  await writeFile(
    join(EVIDENCE_DIR, "source-status.json"),
    `${JSON.stringify(sourceSummary, null, 2)}\n`,
  );

  const app = createApp({ store });
  server = Bun.serve({ port: 0, fetch: app });
  const base = `http://127.0.0.1:${server.port}`;

  const healthRes = await fetch(`${base}/health`);
  const health = (await healthRes.json()) as {
    ok?: boolean;
    generatedAt?: string;
    stale?: boolean;
    sources?: unknown[];
  };
  record(
    healthRes.status === 200 &&
      health.ok === true &&
      typeof health.generatedAt === "string" &&
      Array.isArray(health.sources) &&
      health.sources.length === EXPECTED_SOURCES.length,
    "/health reports ok with per-source status",
    `${healthRes.status}, ${health.sources?.length ?? 0} sources`,
  );

  const apiRes = await fetch(`${base}/api/opportunities`);
  const apiCatalog = (await apiRes.json()) as Catalog;
  record(
    apiRes.status === 200 &&
      Array.isArray(apiCatalog.items) &&
      apiCatalog.items.length === catalog.items.length &&
      Array.isArray(apiCatalog.needsVerification) &&
      Array.isArray(apiCatalog.sources) &&
      apiCatalog.sources.length === catalog.sources.length &&
      apiCatalog.items.every(validOpportunity),
    "/api/opportunities returns the normalized catalog",
    `${apiRes.status}, ${apiCatalog.items?.length ?? 0} items`,
  );

  const homeRes = await fetch(`${base}/`);
  const home = await homeRes.text();
  const csp = homeRes.headers.get("content-security-policy") ?? "";
  record(
    homeRes.status === 200 &&
      (homeRes.headers.get("content-type") ?? "").includes("text/html") &&
      csp.includes("default-src 'self'") &&
      csp.includes("script-src 'self'") &&
      homeRes.headers.get("x-content-type-options") === "nosniff",
    "GET / returns HTML with security headers",
    `${homeRes.status}, CSP ${csp ? "present" : "missing"}`,
  );
  record(
    home.includes('id="track-rail"') &&
      home.includes('id="results-region"') &&
      home.includes('id="detail"') &&
      home.includes('id="sources-panel"') &&
      home.includes('class="rows" id="rows"') &&
      home.includes("/vendor/htmx.min.js") &&
      home.includes('data-track="online"') &&
      home.includes('data-track="flyout"') &&
      home.includes('data-track="hungary"') &&
      home.includes('id="format"') &&
      home.includes('id="ends"') &&
      home.includes('id="source"') &&
      home.includes('id="prize"') &&
      home.includes('class="pagination"') &&
      home.includes("Source status"),
    "SSR finder includes tracks, advanced filters, pagination, detail, sources and vendored htmx",
  );
  const pageTwoRes = await fetch(`${base}/?page=2`);
  const pageTwoHtml = await pageTwoRes.text();
  record(
    pageTwoRes.status === 200 && pageTwoHtml.includes("Page 2 of"),
    "GET /?page=2 renders the second results page",
    `${pageTwoRes.status}`,
  );

  const cssRes = await fetch(`${base}/styles.css`);
  const css = await cssRes.text();
  record(
    cssRes.status === 200 && css.includes("--main") && css.includes("prefers-reduced-motion"),
    "styles.css serves tokens and reduced-motion support",
    `${cssRes.status}, ${css.length} bytes`,
  );
  const htmxRes = await fetch(`${base}/vendor/htmx.min.js`);
  const htmx = await htmxRes.text();
  record(
    htmxRes.status === 200 && htmx.length > 1000 && htmx.includes("htmx"),
    "vendored htmx serves locally",
    `${htmxRes.status}, ${htmx.length} bytes`,
  );

  for (const track of ["online", "flyout", "hungary"] as const) {
    const trackRes = await fetch(`${base}/?track=${track}`);
    const trackHtml = await trackRes.text();
    const trackItems = catalog.items.filter((item) => item.track === track);
    const ok =
      trackRes.status === 200 &&
      trackHtml.includes(`data-track="${track}"`) &&
      (trackItems.length > 0
        ? trackHtml.includes(`/partials/opportunities/${trackItems[0]?.id}`)
        : track === "hungary" && trackHtml.includes("No confirmed Hungarian hackathons yet"));
    record(
      ok,
      `${track} track renders its rows or honest empty state`,
      `${trackItems.length} confirmed`,
    );
  }

  const searchItem = catalog.items[0];
  const token =
    searchItem?.title.match(/[\p{L}\p{N}]{3,}/u)?.[0] ?? searchItem?.title.slice(0, 8) ?? "";
  const searchRes = await fetch(`${base}/?q=${encodeURIComponent(token)}`);
  const searchHtml = await searchRes.text();
  record(
    Boolean(searchItem) &&
      searchRes.status === 200 &&
      searchHtml.includes(`/partials/opportunities/${searchItem?.id}`),
    "search filters results and renders matching detail links",
    `q=${token}`,
  );

  const partialRes = await fetch(`${base}/partials/results?track=online`);
  const partial = await partialRes.text();
  record(
    partialRes.status === 200 &&
      !partial.includes("<!doctype html>") &&
      partial.includes('hx-swap-oob="innerHTML"') &&
      partial.includes('id="track-rail"') &&
      partial.includes('id="sources-panel"') === false,
    "htmx results partial updates results, nav and overview",
    `${partialRes.status}, ${partial.length} bytes`,
  );

  const detailItem = catalog.items.find((item) => item.track === "online") ?? catalog.items[0];
  const detailRes = await fetch(`${base}/partials/opportunities/${detailItem?.id}`);
  const detail = await detailRes.text();
  record(
    Boolean(detailItem) &&
      detailRes.status === 200 &&
      detail.includes('id="detail-title"') &&
      detail.includes('aria-label="Close detail"') &&
      detail.includes('target="_blank"') &&
      detail.includes('rel="noopener noreferrer"') &&
      detail.includes("Save") &&
      detail.includes("Open event"),
    "detail fragment renders metadata, save and safe external link",
    detailItem?.title,
  );

  const toggleBody = new URLSearchParams({
    id: detailItem?.id ?? "",
    redirect: "/",
    context: "row",
    savedView: "0",
    openId: "",
  });
  const saveRes = await fetch(`${base}/saved/toggle`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: toggleBody,
    redirect: "manual",
  });
  const savedSetCookie = saveRes.headers.get("set-cookie") ?? "";
  record(
    saveRes.status === 303 &&
      savedSetCookie.includes("findr_saved=") &&
      savedSetCookie.includes("HttpOnly") &&
      savedSetCookie.includes("SameSite=Lax") &&
      savedSetCookie.includes(detailItem?.id ?? "__missing__"),
    "cookie shortlist saves an opportunity with HttpOnly SameSite cookie and 303 fallback",
    `${saveRes.status}, location ${saveRes.headers.get("location")}`,
  );

  const cookieHeader = savedSetCookie.split(";")[0] ?? "";
  const savedHomeRes = await fetch(`${base}/`, { headers: { cookie: cookieHeader } });
  const savedHome = await savedHomeRes.text();
  record(
    savedHomeRes.status === 200 &&
      savedHome.includes('aria-pressed="true"') &&
      savedHome.includes(detailItem?.id ?? "__missing__"),
    "saved cookie round-trips into server-rendered saved state",
    cookieHeader.split("=")[0],
  );

  const unsaveRes = await fetch(`${base}/saved/toggle`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      cookie: cookieHeader,
    },
    body: toggleBody,
    redirect: "manual",
  });
  record(
    unsaveRes.status === 303 && (unsaveRes.headers.get("set-cookie") ?? "").includes("Max-Age=0"),
    "cookie shortlist unsave expires the saved id",
    `${unsaveRes.status}`,
  );

  const htmxToggleRes = await fetch(`${base}/saved/toggle`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "hx-request": "true",
    },
    body: toggleBody,
  });
  const htmxToggleHtml = await htmxToggleRes.text();
  record(
    htmxToggleRes.status === 200 &&
      htmxToggleHtml.includes("rail-saved-count") &&
      htmxToggleHtml.includes("hx-swap-oob") &&
      htmxToggleHtml.includes(`aria-pressed="true"`),
    "htmx save toggle returns button fragment and OOB count",
    `${htmxToggleRes.status}`,
  );

  const refreshPlain = await fetch(`${base}/refresh`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ redirect: "/?track=online" }),
    redirect: "manual",
  });
  record(
    refreshPlain.status === 303 && refreshPlain.headers.get("location") === "/?track=online",
    "plain POST /refresh redirects to the safe finder URL",
    `${refreshPlain.status}`,
  );
  const refreshHtmx = await fetch(`${base}/refresh`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "hx-request": "true",
    },
    body: new URLSearchParams({ redirect: "/" }),
  });
  const refreshHtml = await refreshHtmx.text();
  record(
    refreshHtmx.status === 200 &&
      refreshHtml.includes("Refresh available in") &&
      refreshHtml.includes('id="sources-panel"') &&
      refreshHtml.includes('hx-swap-oob="innerHTML"'),
    "POST /refresh respects 60 s cooldown and updates cooldown notice + OOB sources",
    `${refreshHtmx.status}, ${refreshHtml.includes("Refresh available in") ? "cooldown notice shown" : "no notice"}`,
  );

  server.stop(true);
  server = undefined;

  const failingAdapters: SourceAdapter[] = EXPECTED_SOURCES.map((name) => ({
    name,
    async fetch(ctx: FetchContext): Promise<SourceFetchResult> {
      return {
        source: name,
        state: "error",
        items: [],
        fetchedAt: ctx.now.toISOString(),
        error: "simulated source outage",
      };
    },
  }));
  const staleStore = createCatalogStore({
    adapters: failingAdapters,
    snapshotPath,
    now: () => new Date(),
  });
  const staleCatalog = await staleStore.get();
  record(
    staleCatalog.stale === true &&
      staleCatalog.items.length === catalog.items.length &&
      staleCatalog.sources.some((source) => source.state === "stale"),
    "failed live sources fall back to the saved snapshot as stale",
    `${staleCatalog.items.length} snapshot item(s), ${staleCatalog.sources.filter((source) => source.state === "stale").length} stale source(s)`,
  );
  server = Bun.serve({ port: 0, fetch: createApp({ store: staleStore }) });
  const staleRes = await fetch(`http://127.0.0.1:${server.port}/`);
  const staleHtml = await staleRes.text();
  record(
    staleRes.status === 200 &&
      staleHtml.includes("Showing last saved catalog") &&
      staleHtml.includes("source-state--stale") &&
      staleHtml.includes("simulated source outage"),
    "stale HTML discloses snapshot fallback, last-success time and error",
  );
}

try {
  await main();
  lines.push("ACCEPT PASS");
  console.log("ACCEPT PASS");
} catch (error) {
  const line = `FAIL acceptance — ${errorMessage(error)}`;
  console.error(line);
  lines.push(line);
  process.exitCode = 1;
} finally {
  if (server) server.stop(true);
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
  await mkdir(EVIDENCE_DIR, { recursive: true });
  await writeFile(LOG_PATH, `${lines.join("\n")}\n`);
}
