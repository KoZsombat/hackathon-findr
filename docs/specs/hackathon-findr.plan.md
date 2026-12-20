# findr — design sketch and task plan

## Public types and signatures
```ts
// src/normalize.ts
export type Track = 'online' | 'flyout' | 'hungary';
export type EventFormat = 'online' | 'in-person' | 'hybrid';
export type TravelSupport = 'covered' | 'partial' | 'not-stated';
export type Verification = 'verified' | 'unverified';
export type SourceName = 'devpost' | 'mlh' | 'hackclub' | 'taikai' | 'hackathonhub' | 'university' | 'search';

export interface RawOpportunity {
  source: SourceName;
  sourceUrl: string;
  title: string;
  url: string;
  format: EventFormat;
  location?: string;
  country?: string;          // ISO-3166 alpha-2 when known, e.g. HU
  startsAt?: string;         // ISO instant/date
  endsAt?: string;           // ISO instant/date
  deadline?: string;
  prize?: number;
  currency?: string;
  themes?: string[];
  travelSupport?: TravelSupport;
  verification?: Verification;
  description?: string;
}

export interface Opportunity {
  id: string;                // stable hash of canonical URL (fallback: source+title+date)
  title: string;
  url: string;               // official/organizer URL
  sourceUrl: string;         // where the item was discovered
  sources: Array<{ name: SourceName; url: string }>;
  track: Track;
  format: EventFormat;
  location?: string;
  country?: string;
  startsAt?: string;
  endsAt?: string;
  deadline?: string;
  prize?: number;
  currency?: string;
  themes: string[];
  travelSupport: TravelSupport;
  verification: Verification;
  fetchedAt: string;
  lastCheckedAt: string;
}

export function classifyTrack(format: EventFormat, country?: string, location?: string): Track;
export function canonicalizeUrl(url: string): string;
export function normalizeOpportunity(raw: RawOpportunity, opts: { now: Date }): Opportunity;
export function normalizeAndDedupe(raws: RawOpportunity[], opts: { now: Date }): Opportunity[];
export function partitionCatalog(items: Opportunity[], now: Date): { confirmed: Opportunity[]; needsVerification: Opportunity[] };

// src/sources/registry.ts
export interface FetchContext { fetchImpl: typeof fetch; now: Date; timeoutMs?: number; }
export interface SourceFetchResult {
  source: SourceName;
  state: 'ok' | 'error' | 'disabled';
  items: RawOpportunity[];
  fetchedAt: string;
  error?: string;
  note?: string;
}
export interface SourceAdapter { name: SourceName; fetch(ctx: FetchContext): Promise<SourceFetchResult>; }
export type SourceState = 'ok' | 'stale' | 'error' | 'disabled';
export interface SourceStatus {
  name: SourceName;
  state: SourceState;
  itemCount: number;
  fetchedAt?: string;
  lastSuccessAt?: string;
  error?: string;
  note?: string;
}
export function defaultAdapters(opts?: { env?: Record<string, string | undefined> }): SourceAdapter[];

// src/cache.ts
export interface Catalog {
  generatedAt: string;       // ISO timestamp of catalog build
  stale: boolean;            // true when serving snapshot after failure
  items: Opportunity[];      // confirmed open/upcoming items
  needsVerification: Opportunity[];
  sources: SourceStatus[];
}
export interface CatalogStore {
  get(): Promise<Catalog>;              // fresh cache, in-flight coalesce, live refresh, snapshot fallback
  refresh(): Promise<{ catalog: Catalog; cooldown: boolean; retryAfterSeconds?: number }>;
  lastRefreshAt?: string;
}
export function createCatalogStore(deps: {
  adapters: SourceAdapter[];
  snapshotPath: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  ttlMs?: number;                       // default 900_000 (15 min)
  refreshCooldownMs?: number;           // default 60_000
  timeoutMs?: number;                   // default 10_000
}): CatalogStore;

// src/saved.ts
export function parseSavedCookie(header: string | null): string[];
export function toggleSavedCookie(header: string | null, id: string): { ids: string[]; saved: boolean; setCookie: string };

// src/server.ts
export interface AppDeps { store: CatalogStore; now?: () => Date; }
export function createApp(deps: AppDeps): (request: Request) => Promise<Response>;

// src/render.ts
export function renderPage(model: PageModel): string;
export function renderResults(model: ResultsModel): string;
export function renderDetail(item: Opportunity, saved: boolean): string;
```
`PageModel` / `ResultsModel` carry `catalog`, `query { track, q, travelCovered, savedOnly }`, `savedIds`, `sourceNotice`, and counts computed from the filtered catalog. HTML rendering escapes every feed/source string; no raw source HTML is inserted.

## Module edges and data flow
```text
src/sources/{devpost,mlh,hackclub,taikai,hackathonhub,universities,search}.ts
   -> src/sources/http.ts (timeout, allowlist, robots, rate-limit, fetchText)
   -> src/normalize.ts (RawOpportunity -> Opportunity)
src/sources/registry.ts -> adapter modules
src/cache.ts -> registry -> normalize -> data/cache/opportunities.json
src/server.ts -> cache + saved + render
src/render.ts -> normalize types only
scripts/accept.ts -> createApp + real HTTP server
```
No imports point back into `server.ts`; adapters never import render/cache. `server.ts` runs `Bun.serve` only under `import.meta.main` so tests import `createApp`.

Data flow:
1. `createCatalogStore` loads `data/cache/opportunities.json` (if present) and keeps it in memory.
2. `get()` returns fresh memory when within TTL; otherwise coalesces one in-flight fetch across all adapters with per-source timeouts, normalizes/dedupes, partitions confirmed vs needs-verification, writes the snapshot on success, and isolates failed adapters.
3. If live fetches fail and a snapshot exists, return the snapshot with `stale: true` and `lastSuccessAt`/errors preserved. With neither live nor snapshot data, return an honest error state.
4. HTTP routes: `GET /` full SSR; `GET /partials/results` results fragment; `GET /partials/opportunities/:id` detail; `POST /saved/toggle` cookie-backed button fragment (htmx) or 303 redirect (plain form); `POST /refresh` results fragment with cooldown notice; `GET /api/opportunities` canonical JSON; `GET /health` JSON. Query state: `track=all|online|flyout|hungary`, `q`, `travel=covered`, `saved=1`.
5. Search matches title/location/source/themes case- and accent-insensitively. Counts reflect the current track/search/travel/saved filters. Confirmed items are sorted by nearest upcoming start/deadline; needs-verification items live in their own section with source links.

## Failure modes and responses
| Failure | Response |
| --- | --- |
| Source timeout/network/parse error | Isolate to that source; other sources still render; `SourceStatus.state = error`; use snapshot item subset as `stale` when available. |
| All live sources fail with snapshot | Render catalog with clear stale banner and last-success time; never label as fresh. |
| No live data and no snapshot | 200 HTML error state naming the failure and a refresh action; `/api/opportunities` returns `{ stale: true, items: [], sources }`. |
| Missing/invalid Google CSE keys | Search adapter `disabled` with explicit reason; other discovery still runs. |
| Search/crawl hit lacks reliable date/venue | Goes to `needsVerification`, labelled unverified, no upcoming sort/count; still source-linked. |
| Refresh inside 60 s cooldown | No upstream fetch; fragment shows retry-after notice. |
| Invalid track/query/ID | Clamp invalid track to `all`; unknown opportunity detail is 404; empty query result shows designed empty state. |
| Untrusted HTML/URL in a feed | Escape all text; allowlist only http(s) URLs for links; reject javascript/data URLs. |
| Cookie overflow/tampering | Parse only ≤50 known IDs from `findr_saved`; unknown IDs ignored; cookie is `HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`. |

## Test seams
| Seam | Public interface | Catches | Misses |
| --- | --- | --- | --- |
| Adapter fixture seam | `adapter.fetch({ fetchImpl, now })` with recorded real payloads | mapping, pagination, source failures, disabled config | live upstream changes until acceptance probe |
| Normalization seam | `normalizeAndDedupe`, `classifyTrack`, `partitionCatalog` | track rules, date window, travel flag, dedupe, unverified bucket | HTTP rendering |
| HTTP app seam | `createApp({ store })` `Request -> Response` | routes, htmx fragment contracts, cookies, filters, error/empty states, escaping | actual browser layout |
| Cookie helpers | `parseSavedCookie`, `toggleSavedCookie` | saved toggle/persistence bounds | cookie flags on response (covered at HTTP seam) |
| Acceptance seam | `bun run accept` | end-to-end live/cached server behavior, HTML/API/cookie round trip | visual polish (covered by product-ui checks) |

## Dependency graph and checkpoints
```text
task:1 (contract + pipeline + API)
  ├─> task:2 (prototype + style + UI) ──┐
  ├─> task:3 (crawl + search) ──────────┼─> task:5 (gates + evidence + acceptance)
  └─> task:4 (extra feeds + refresh/UI) ┘   (task:4 depends on task:1, task:2)
```
- Checkpoint after tasks 1–3: `bun test src`, `bun run typecheck`, `/api/opportunities` live probe, browser smoke on `/`; review before continuing.
- Tasks 3 and 4 are independent after task 1/2 and could be split across workers later; single-agent execution runs them serially in dependency order.
- Budget: `standard` (the loop skill's `models.md` is absent in this install; recorded as not measured/factual gap). Split-build is unavailable because no two-family Build panel is configured; TDD runs in the main context with fixtures frozen in the task log.

## Rollback
No database or migration. Revert the branch or individual task commits; disable a noisy adapter by removing it from `defaultAdapters`; delete `data/cache/opportunities.json` to clear the real snapshot; `STYLE.md` and docs are additive.
