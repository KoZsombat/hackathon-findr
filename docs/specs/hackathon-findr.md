# findr — hackathon finder
Status: done
Tracker: none

## Change brief
- Problem: Hackathon opportunities are scattered across public feeds, university pages, Hungarian sources and search results; finding online, fly-out and Hungary events means checking many places.
- Current behavior: The directory is empty; no app or data pipeline exists.
- Proposed approach: Build `findr`, a server-rendered Bun + TypeScript web app with vendored htmx, aggregating live APIs and respectful site/university crawls plus optional Google Programmable Search into Online, Fly-out and Hungary tracks with search, filters, source links, verification labels and a cookie-backed shortlist.
- What could break: Live sources may fail, rate-limit or omit dates; unverified crawl items must be labelled, not counted as confirmed; Google HTML scraping is forbidden; Hungarian coverage depends on crawlable public pages; stale cached snapshots must be disclosed when sources fail.

## Problem
Hackathon-goers must currently check Devpost, MLH, Hack Club, TAIKAI, European aggregators, Hungarian university pages and search results separately to find online, international fly-out and Hungarian opportunities. No single low-friction finder exists in this repo.

## Outcome
A locally run `findr` app at `http://localhost:3000` shows real, source-linked opportunities across **Online**, **Fly-out** and **Hungary** tracks, with counts, search, a Travel covered filter, detail/source links, verification labels, a saved shortlist, manual refresh, and honest loading/empty/stale/error states at 1440×900 and 390×844. `bun run accept` exits 0 when the slice works end to end.

## Decided
- Audience: students and early-career developers; no accounts, retention stance `none`.
- Track vocabulary: remote-only events are **Online**; in-person/hybrid events outside Hungary are **Fly-out**; in-person/hybrid events in Hungary are **Hungary**; one event appears once under one primary track; themes are tags.
- Fly-out: show a **Travel covered** filter only when travel or accommodation support is explicitly stated by the source or official event page; otherwise status is `not-stated`.
- Sources: live public APIs (Devpost, MLH, Hack Club, TAIKAI, Hackathon Hub), robots-respecting crawls of configured Hungarian university/organizer sites, and optional Google Programmable Search JSON API via `GOOGLE_CSE_API_KEY` + `GOOGLE_CSE_CX`; never scrape Google HTML.
- Event window: confirmed open/upcoming future events in the main list; past events hidden; undated or unstructured crawl hits go to a separate **Needs verification** list with source link and last-checked date; Hungarian emptiness is shown honestly.
- Stack: Bun 1.4.2 + TypeScript server-rendered HTML + vendored htmx 2.0.11 (0BSD); no frontend framework and no custom client JS; links and forms work as plain SSR fallback and htmx upgrades them to partial swaps.
- Toolchain: dev-only `typescript`, `@types/bun`, `@biomejs/biome`; zero runtime npm dependencies; UI copy in English while preserving Hungarian event titles.
- Visual direction: dark, compact, hairline-paneled CommandCode-panel-inspired UI; main colour `#7C5CFF` with tokens derived by `palette.py`; no glow, glass blur, gradients or oversized cards.
- Storage: in-memory source cache with 15-minute TTL plus real snapshot fallback at `data/cache/opportunities.json`; saved IDs in an `HttpOnly; SameSite=Lax` cookie; no database.
- Exemplar: none, asked — empty repo with no existing golden file; follow the stack, prototype and `STYLE.md` set under this spec.
- Task 5 gates: `scripts/accept.ts` runs the real Bun server with live default adapters (isolated temp snapshot), asserts `/health`, `/api/opportunities`, Online + Fly-out confirmed rows, source links, HTML/CSS/htmx, track/search, detail partial, cookie save/unsave, refresh cooldown, and a deterministic stale-snapshot HTML fallback; writes `acceptance.log`, `api-opportunities.json`, `source-status.json`.
- Task 5 CI: GitHub Actions Ubuntu job with `actions/checkout@v4`, `oven-sh/setup-bun@v2` (Bun 1.4.2), `bun install --frozen-lockfile`, `browser-actions/setup-chrome@v1` exporting `CHROME_PATH`, then `sh verify.sh`.
- Task 5 evidence tiers checked by `scripts/check-evidence.sh <ui|data|full>`: `ui` = rendered.html, design-lint.txt, flows.json, desktop-dark.png, mobile-dark.png, check.log; `data` = api-opportunities.json, source-status.json; `full` adds perf.json, acceptance.log; every evidence file must exist, be non-empty, truthful, and ≤2 MB.
- Follow-up: confirmed results paginate at 15/page with URL-synced `page`; filters add format, ends window (7/30 days), source and prize-listed; all filters round-trip through htmx partials and track switches reset page; clear filters resets everything; internal planning/process docs and obsolete prototype screenshots removed.

## Non-goals
- Accounts, authentication, notifications, payments, project submissions, native apps, deployment or release automation.
- Scraping Google Search HTML, bypassing CAPTCHA/login walls, ignoring `robots.txt`, or adding paid/keyed sources without an explicit key.
- Claiming exhaustive internet coverage; coverage is the configured source registry plus optional search provider, and the registry stays extensible.
- A past-event archive UI (past events remain available in source payloads only).
- Presenting fixture, invented or unverified events as confirmed live opportunities.

## Constraints
- Working branch: `spec/hackathon-findr`; tracker local (`tracker: none`).
- Stack/files: `package.json`, `tsconfig.json`, `biome.json`, `src/server.ts`, `src/render.ts`, `src/normalize.ts`, `src/cache.ts`, `src/saved.ts`, `src/sources/registry.ts`, `src/sources/*.ts`, `src/sources/sites.json`, `public/styles.css`, `public/vendor/htmx.min.js`, `public/favicon.svg`, `scripts/accept.ts`, `scripts/check-app.ts`, `verify.sh`, `.github/workflows/ci.yml`.
- Source rules: allowlisted public URLs only, identify the crawler, respect `robots.txt`, rate-limit to ≤1 request/second per host, sanitize all feed HTML, keep source attribution and never copy raw untrusted HTML into the page.
- Product UI: run the throwaway clickable prototype before final markup; `STYLE.md` passes `plan_check.py --new`; meet semantic/accessibility/responsive floors at 1440×900 and 390×844, keyboard operation, visible focus, reduced motion; htmx-only interactivity.
- Data truth: only source-provided fields; no invented dates, prizes, travel support or claims; stale snapshots show `stale` plus last-success time.
- Tests are deterministic with recorded real payload fixtures; live probes belong in acceptance/source-status evidence, not unit tests.
- Test seams (confirmed in `docs/specs/hackathon-findr.plan.md`): source adapter `fetch(ctx)` with injected `fetchImpl`, pure normalization exports, `createApp(deps)` HTTP handler, cookie helpers, and `bun run accept` end to end.
- No new runtime dependency or custom frontend build without approval; htmx is vendored at the pinned version.

## Vocabulary
- Opportunity — one hackathon/event/source listing in the normalized catalog.
- Online — remote/digital opportunity.
- Fly-out — in-person or hybrid opportunity outside Hungary, optionally with explicit travel support.
- Hungary — in-person or hybrid opportunity with a venue in Hungary.
- Needs verification — crawl/search hit without a reliable date/venue; shown with source link and `unverified` label, not as confirmed upcoming.
- Source status — per-source ok/stale/error/disabled state with fetchedAt/lastCheckedAt.
- Saved — IDs in the visitor's cookie-backed shortlist, with no account.

## Tasks
- [x] **Task 1 — Bootstrap repo contract and data pipeline** (Scope L; Depends on: none; Re-grill: none)
  - Acceptance: package/tooling and trust docs exist; htmx is vendored; Devpost/MLH/Hack Club adapters normalize real recorded fixtures into `Opportunity`; `/api/opportunities` and `/health` return normalized catalog plus per-source status; cache/snapshot write works.
  - Verification: `bun test src/sources src/normalize.test.ts`, `bun run typecheck`, and a local `curl -fsS http://localhost:3000/api/opportunities`.
  - Files: `package.json`, `tsconfig.json`, `biome.json`, `AGENTS.md`, `docs/{security,CONSTRAINTS,CONTEXT,decisions,EXEMPLARS,feature-map,mistakes,program}.md`, `docs/specs/README.md`, `src/{normalize,cache,server}.ts`, `src/sources/{registry,http,devpost,mlh,hackclub}.ts`, fixtures under `src/fixtures/`.
- [x] **Task 2 — Style lock, prototype and htmx finder UI** (Scope L; Depends on: task 1; Re-grill: task 2)
  - Acceptance: `STYLE.md` passes `plan_check.py --new`; throwaway `prototype/findr.html` is verified at 1440×900 and 390×844 and removed; SSR `/` and htmx partials provide track/search/travel filters, detail panel, cookie shortlist, refresh, loading/empty/error/success states, and keyboard/a11y behavior.
  - Verification: `bun test src/render.test.ts src/saved.test.ts`, `bun run typecheck`, `bun run ui:check`.
  - Files: `STYLE.md`, `prototype/findr.html` (deleted), `src/{render,saved,server}.ts`, `public/styles.css`, `public/vendor/htmx.min.js`, `public/favicon.svg`, `scripts/check-app.ts`, UI tests.
- [x] **Task 3 — Hungarian, university and search discovery** (Scope M; Depends on: task 1; Re-grill: task 3)
  - Acceptance: robots/rate-limit fetch helper, `src/sources/sites.json`, `universities.ts`, and `search.ts` return source-linked items; unverified hits land in **Needs verification**; Hungarian track shows confirmed items or an honest empty state; search reports disabled reason when keys are missing.
  - Verification: `bun test src/sources/universities.test.ts src/sources/search.test.ts src/normalize.test.ts`, `bun run typecheck`, and a local `/api/opportunities` check for Hungary/Needs verification/source status.
  - Files: `src/sources/{http,sites.json,universities,search,registry}.ts`, `src/normalize.ts`, `src/render.ts`, `src/server.ts`, fixtures/tests.
- [x] **Task 4 — Extra feeds, refresh and source health** (Scope M; Depends on: tasks 1, 2; Re-grill: task 4)
  - Acceptance: TAIKAI and Hackathon Hub adapters normalize fixtures; request coalescing/TTL and `POST /refresh` respect 60 s cooldown; snapshot fallback marks `stale`; source-status UI shows ok/stale/error/disabled truthfully.
  - Verification: `bun test src/sources/taikai.test.ts src/sources/hackathonhub.test.ts src/cache.test.ts`, `bun run typecheck`, and a local refresh + browser flow probe.
  - Files: `src/sources/{taikai,hackathonhub,registry}.ts`, `src/cache.ts`, `src/server.ts`, `src/render.ts`, tests.
- [x] **Task 5 — Gates, evidence, CI and acceptance** (Scope L; Depends on: tasks 1–4; Re-grill: task 5)
  - Acceptance: `scripts/accept.ts`, `verify.sh`, `scripts/check-evidence.sh`, `.github/workflows/ci.yml`, evidence under `docs/evidence/hackathon-findr/`, `docs/specs/hackathon-findr.log.md`, and final checks are in place; `bun run accept` and `sh verify.sh` exit 0; product-ui lint/browser checks pass with both screenshots reviewed.
  - Verification: `bun run accept`, `sh verify.sh`, product-ui `design_lint.py --style STYLE.md` and `check.mjs --url http://127.0.0.1:3000 --scheme dark --flows docs/evidence/hackathon-findr/flows.json --out docs/evidence/hackathon-findr/`.
  - Files: `scripts/{accept,check-app,check-evidence.sh}`, `verify.sh`, `.github/workflows/ci.yml`, `docs/evidence/hackathon-findr/**`, `docs/specs/hackathon-findr.log.md`, `docs/{feature-map,mistakes}.md`.

## Deferred
- task 2: settled — user replied `keep` after prototype review; direction recorded in `STYLE.md`, prototype removed before final markup.
- task 3: settled via scout research in `docs/specs/hackathon-findr.task3-research.md`; implemented bounded seeds, robots/rate checks, Google CSE query set, and tightened hackathon keyword filters.
- task 4: confirm live TAIKAI GraphQL date fields and Hackathon Hub parse contract against current responses before coding adapters.
- task 5: settled — accept runs live default adapters with an isolated snapshot plus deterministic stale fallback; CI uses Bun 1.4.2 + Chrome setup then `sh verify.sh`; evidence tiers are ui/data/full checked by `scripts/check-evidence.sh`.

## Verify
ACCEPT: bun run accept
Also: `sh verify.sh`; run product-ui `design_lint.py` on the rendered snapshot with `--style STYLE.md`; run `check.mjs --url http://127.0.0.1:3000 --scheme dark --flows docs/evidence/hackathon-findr/flows.json --out docs/evidence/hackathon-findr/`; view 1440×900 and 390×844 screenshots and manually check error/empty/save/refresh states.

## Open questions
- (none)
