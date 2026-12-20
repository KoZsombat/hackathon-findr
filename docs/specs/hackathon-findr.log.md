# findr — build log

- budget: standard (loop `models.md` absent in this install; cross-family split unavailable, TDD runs in main context)
- tracker: none (local spec authoritative)
- branch: `spec/hackathon-findr`
- exemplar: none, asked — empty repo; user confirmed Bun SSR + vendored htmx stack, `#7C5CFF` dark CommandCode-panel direction, and spec/plan.

## Decisions
- 2026-12-20 Approve seed spec and design sketch | `docs/specs/hackathon-findr.md` Status: ready; `docs/specs/hackathon-findr.plan.md`; `sh scripts/program-check.sh` exit 0 | reversible: yes
- 2026-12-20 Standard budget chosen because `models.md` is absent | skill install inspection; log header | reversible: yes
- 2026-12-20 Test seams fixed: adapter `fetch(ctx)` with fixture `fetchImpl`, pure normalization, `createApp` HTTP handler, cookie helpers, `bun run accept` | `docs/specs/hackathon-findr.plan.md` Test seams table; Task 1 tests | reversible: yes
- 2026-12-20 Use adapter-injected `FetchLike` instead of global `typeof fetch` | Bun `typeof fetch` includes preconnect property; `src/sources/registry.ts` | reversible: yes
- 2026-12-20 Parse shared-month Devpost ranges and single-day dates with year rollover | live probe 91 -> 0 needs verification; `src/sources/devpost.devpost.test` passed | reversible: yes

## Cost Task 1
- budget: standard
- panel: 1 (self, split-build unavailable: no cross-family Build panel configured)
- tokens: not measured
- wall: not measured

## Task 1
- Files added: package/tooling, vendored htmx 2.0.11, trust docs, source registry/http, Devpost/MLH/Hack Club adapters, recorded fixtures, normalization/dedupe, cache/store, `createApp` API routes, tests.
- Exemplar: none, asked (greenfield; golden patterns recorded in `docs/EXEMPLARS.md`).
- Checks:
  - `bun test src/sources src/normalize.test.ts` -> PASS 18 passed
  - `bun test src/cache.test.ts src/server.test.ts` -> PASS 11 passed
  - `bun run lint` -> PASS 17 files checked, no fixes
  - `bun run typecheck` -> PASS (tsc --noEmit exit 0)
  - `bun test` -> PASS 29 passed
  - `bun run build` -> PASS bundled 8 modules, `dist/server.js` 24.53 KB (dist removed)
  - Live probe `PORT=4317 bun src/server.ts` -> `/health` ok; `/api/opportunities` confirmed 95, needsVerification 91, sources ok: devpost 148, mlh 24, hackclub 14; snapshot 142K written; server stopped.
- Decisions:
  - Track partition and travel-support default | `src/normalize.test.ts` 11 passed | reversible: yes
  - Adapter error isolation returns `SourceStatus.error` without throwing | adapter tests | reversible: yes
  - Cache snapshot fallback marks stale and preserves lastSuccessAt | `src/cache.test.ts` | reversible: yes
- Notes: live probe found 91 needs-verification items because Devpost date strings like `Dec 10 - 26, 2026` and single-day `Feb 06, 2027` were not parsed; fixed `parseDevpostDates` and added regression tests.
- Follow-up checks: `bun test src/sources/devpost.test.ts` -> PASS 3 passed; `bun test` -> PASS 30 passed; live store probe -> 186 confirmed (94 online, 92 flyout), 0 needs, sources ok (devpost 148, mlh 24, hackclub 14).

## Cost Task 2
- budget: standard
- panel: 1 reviewer (PrototypeReview, reviewer agent, one family) + main thread; split-build unavailable
- tokens: not measured
- wall: not measured

## Task 2
- Files: `STYLE.md`, `src/{render,saved,server}.ts`, `public/{styles.css,favicon.svg}`, `scripts/check-app.ts`, `src/{render,saved,server.ui}.test.ts`, `docs/evidence/hackathon-findr/{flows.json,ui/*,prototype/*,rendered.html,design-lint.txt}`; prototype HTML removed.
- Exemplar: none, asked (greenfield); golden UI patterns: `src/render.ts` SSR+htmx partials, `public/styles.css` token system, `src/saved.ts` cookie state.
- Re-grill task 2: prototype built and verified; user replied `keep`; accepted direction is left rail + 3 count panels + deadline-density strip + ruled rows + detail panel, SSR + htmx, no prototype banner/custom JS.
- Decisions:
  - Use htmx meta config `{"includeIndicatorStyles":false,"defaultSettleDelay":0}` to keep strict `style-src 'self'` CSP and avoid settle click delay | `src/render.ts`; `bun run ui:check` console errors none, flow 27 steps pass | reversible: yes
  - Saved-view unsave targets `#results-region` (server returns refreshed results + OOB count/detail) so empty state/count update truthfully | `src/render.ts` `renderSaveForm`, `src/server.ts` `/saved/toggle`; flow steps 19–23 pass | reversible: yes
  - Use `--border-control: #6A6970` override for 3:1 non-text contrast on controls | `STYLE.md` tokens/override; `design_lint.py` 0 warnings | reversible: yes
- Checks:
  - `bun run lint` -> PASS 23 files, no fixes
  - `bun run typecheck` -> PASS (tsc --noEmit)
  - `bun test` -> PASS 55 passed across 9 files
  - `bun run ui:check` -> PASS design_lint 0/0; check.mjs desktop 1440x900 ok, mobile 390x844 ok; flow `findr-ui-smoke` 27 steps ok; screenshots saved in `docs/evidence/hackathon-findr/ui/`
  - Viewed desktop and mobile screenshots; no overflow, populated fold, detail placeholder, source ledger, real 186 confirmed live rows.
- Notes: prototype review agent findings applied (focus retention, close-then-focus, mobile rail/topbar overlap, same-day deadlines, 44px mobile targets/16px input, control border contrast, accessible detail label, refresh ledger sync, spacing). Task 3 worktree `task/hackathon-findr-task3` completed by `Task3DiscoveryLayer`; integration next.

## Cost Task 3
- budget: standard
- panel: 1 worker (Task3DiscoveryLayer) + 1 security reviewer (Task3DiscoveryReview, one family) + main integration
- tokens: not measured
- wall: not measured

## Task 3
- Files: `src/sources/{http,sites.json,universities,search,registry}.ts`, fixtures `src/fixtures/{eelisa-events,epitesz-list,epitesz-stoczek,google-cse,luma-calendar,luma-event,uni-obuda-tec,university-*.html,university-leads}.json/html`, tests `src/sources/{http,universities,search}.test.ts`; main integration updates `src/render.ts` (Needs source link), `src/sources/search.test.ts`, `src/sources/sites.json` keyword tightening.
- Exemplar: Task 1 adapter seam (`src/sources/devpost.ts` → `src/sources/universities.ts`/`search.ts`) and `docs/specs/hackathon-findr.task3-research.md` seeds/queries.
- Re-grill task 3: deferred seed URLs/queries settled from scout research; live robots checks and page structure used; seed keywords tightened to hackathon terms; no authenticated/blocked sources.
- Worker/delegate: `Task3DiscoveryLayer` in isolated worktree `/Users/zsombor/Documents/innovations/hackathon-findr-task3`, branch `task/hackathon-findr-task3`; parent integrated files; worktree remains until cleanup.
- Security review findings fixed:
  - Fetch bodies read with timeout active and 2 MB cap; redirect bodies cancelled.
  - Redirect hops re-checked for robots, public host/DNS resolution and per-host rate limit; Crawl-delay honored.
  - Prose deadline parser requires explicit deadline cue and rejects deadlines matching event date range; naive JSON-LD datetimes converted as Europe/Budapest; hybrid format recognized for mixed online/in-person text.
  - Search key redaction covers both raw and URL-encoded forms; Needs verification source links use lead URL (`item.url`) rather than keyed API endpoint.
- Checks:
  - `bun test src/sources/http.test.ts src/sources/universities.test.ts src/sources/search.test.ts` -> PASS 31 passed
  - `bun run lint` -> PASS 28 files, no fixes
  - `bun run typecheck` -> PASS
  - `bun test` -> PASS 86 passed across 12 files
  - Live catalog probe (`defaultAdapters`, no Google keys): 190 confirmed / 2 needs at final UI check; confirmed Hungary includes **Stoczek Revisited - At the city - BME Campus crossroads** (2027-02-09..11, deadline 2026-11-16), sources devpost/mlh/hackclub/university ok, search disabled with explicit missing-keys note; no false `30 April 2027` call after keyword tightening.
  - `bun run ui:check` -> PASS design_lint 0/0; desktop/mobile ok; flow 27 steps ok; screenshots updated in `docs/evidence/hackathon-findr/ui/`.
- Decisions:
  - Cluster: robots/DNS/body cap hardening verified by tests + live catalog | `src/sources/http.ts`; `bun test` 86 pass | reversible: yes
  - Keyword tightening removes generic calls/non-hackathon noise | `src/sources/sites.json`; live probe Hungary confirmed 1 (Stoczek), needs 2 | reversible: yes
- Resume next: Task 4 (TAIKAI/Hackathon Hub adapters + refresh/source health).

## Cost Task 4
- budget: standard
- panel: 1 worker (Task4Scout research, read-only) + main integration; split-build unavailable
- tokens: not measured
- wall: not measured

## Task 4
- Files: `src/sources/{taikai,hackathonhub,registry}.ts`, fixtures `src/fixtures/{taikai-challenges.json,hackathonhub-2027.html,hackathonhub-event-etherlaken.html,hackathonhub-event-ai4life.html,hackathonhub-event-vibecoding.html}`, tests `src/sources/{taikai,hackathonhub,search}.test.ts`, `src/{render,server.ui}.test.ts`; source status/refresh UI already wired from Tasks 1–2, covered with new state + cooldown tests.
- Exemplar: adapter `fetch(ctx)` seam -> `src/sources/devpost.ts`/`mlh.ts`; robots/rate-limited `politeFetchText` -> `src/sources/universities.ts`.
- Re-grill task 4: source contract settled from live probes and `Task4SourceContracts` research: TAIKAI public GraphQL GET with active/future OR filter; Hackathon Hub JSON-LD CollectionPage/ItemList + Event detail prerender facts, bounded detail fetches, official URLs from `offers.url`/register link.
- Decisions:
  - Omit TAIKAI GraphQL `page: 1` argument: filtered query returns zero rows when explicit page is sent; one bounded perPage=100 request | live probe `page: 1` -> 0 rows vs omitted -> Elysium; `src/sources/taikai.test.ts` asserts no `page:` | reversible: yes
  - TAIKAI dates: startsAt = min of steps/registration timestamps; endsAt = max step timestamp falling back to registration end | fixture Elysium Dec 15 -> Feb 15, deadline Jan 21 | reversible: yes
  - Hackathon Hub caps detail fetches at 6 nearest upcoming events, skips list-only events without official external URL, and reports skipped detail count in note | live probe 6 items in 7.1s; `hackathonhub.test.ts` partial-failure case | reversible: yes
  - Travel support detection is sentence-scoped and ignores winner/prize/conditional sentences; accommodation-only is `partial`, explicit travel is `covered` | fixtures AI4Life not-stated vs ETHERLAKEN partial; `detectTravelSupport` | reversible: yes
- Checks:
  - `bun test src/sources/taikai.test.ts src/sources/hackathonhub.test.ts` -> PASS 9 tests
  - `bun test src/sources/taikai.test.ts src/sources/hackathonhub.test.ts src/cache.test.ts src/render.test.ts src/server.ui.test.ts src/sources/search.test.ts` -> PASS 42 tests across 6 files
  - `bun run lint` -> PASS 32 files, no fixes
  - `bun run typecheck` -> PASS (`tsc --noEmit`)
  - `bun test` -> PASS 97 tests across 14 files
  - Live probe `taikaiAdapter` / `hackathonHubAdapter` -> `taikai` ok 1 Elysium verified; `hackathonhub` ok 6 upcoming events verified, 7.1s bounded
  - Live store + refresh probe -> 195 confirmed / 2 needs; sources devpost 149, mlh 24, hackclub 14, taikai 1, hackathonhub 6, university 5, search disabled (missing Google keys); `refresh()` cooldown true retryAfterSeconds 53; htmx `POST /refresh` 200 notice + OOB sources panel; plain `POST /refresh` 303
  - `bun run ui:check` -> PASS design_lint 0/0; desktop 1440x900 and mobile 390x844 ok; flow 27 steps; 194 confirmed / 2 needs; screenshots updated in `docs/evidence/hackathon-findr/ui/`
- Notes: TAIKAI filtered challenges query silently returns `[]` when `page: 1` is included; query now omits page and keeps one capped request. Hackathon Hub live list contains same official URL for multi-campus CS Network events; canonical URL dedupe merges them (existing store behavior), not changed in this task.

## Cost Task 5
- budget: standard
- panel: 1 (self + product-ui checker; split-build unavailable: no cross-family Build panel configured)
- tokens: not measured
- wall: not measured

## Task 5
- Files: `scripts/accept.ts`, `scripts/check-app.ts`, `scripts/check-evidence.sh`, `verify.sh`, `.github/workflows/ci.yml`, `docs/evidence/hackathon-findr/{README.md,flows.json,rendered.html,design-lint.txt,desktop-dark.png,mobile-dark.png,check.log,acceptance.log,api-opportunities.json,source-status.json,perf.json}`, `docs/{feature-map,decisions,program,specs/hackathon-findr,specs/hackathon-findr.log}.md`.
- Exemplar: `createApp` HTTP seam -> `src/server.ts`; product-ui checking loop -> `scripts/check-app.ts`; workplace evidence plan -> `docs/workplace-plan.md`.
- Re-grill task 5: deferred decisions settled in spec `## Decided` — acceptance assertions run the real Bun server on live default adapters with an isolated temp snapshot, then a deterministic failing-adapter store validates snapshot fallback/stale HTML; CI mirrors the plan (checkout@v4, setup-bun@v2 Bun 1.4.2, frozen install, Chrome setup, `sh verify.sh`); evidence tiers checked by `scripts/check-evidence.sh <ui|data|full>`.
- Decisions:
  - `scripts/accept.ts` does live end-to-end HTTP checks and writes `acceptance.log`, `api-opportunities.json`, `source-status.json`; temp snapshot avoids relying on repo cache and deterministic stale fallback proves disclosure | `bun run accept` -> 28 PASS checks, `ACCEPT PASS`, 195 confirmed / 2 needs (online 97, flyout 97, hungary 1) | reversible: yes
  - Evidence layout normalized to spec command `check.mjs --out docs/evidence/hackathon-findr/` (root PNGs + `check.log`; removed duplicate old `ui/` folder); UI flows extended with keyboard focus-visible, reduced-motion and refresh-cooldown steps (34 steps) | `bun run ui:check` PASS; `check-evidence.sh full` PASS | reversible: yes
  - Web Vitals recorded from local headless WebKit `tab.vitals()` after warm catalog + htmx detail click; perf.json carries LCP 164 ms, CLS 0, INP 40 ms and server timings fallback data | `docs/evidence/hackathon-findr/perf.json`; `bun run accept` warm GET / 14.4 ms | reversible: yes
  - `verify.sh` runs the exact workplace gate (`lint`, `typecheck`, `test`, `build`, `accept`, `check-evidence.sh full`); CI sets up Bun + Chrome and runs `sh verify.sh` | `sh verify.sh` exit 0; `.github/workflows/ci.yml` | reversible: yes
- Checks:
  - `bun run ui:check` -> PASS design_lint 1 file, 0 failures, 0 warnings; desktop 1440x900 dark ok; mobile 390x844 dark ok; flow `findr-ui-smoke` ok (34 steps); screenshots reviewed (desktop/mobile no overflow, populated tracks, source status)
  - `bun run accept` -> PASS 28 checks + `ACCEPT PASS` (195 confirmed, 2 needs; online=97, flyout=97, hungary=1; all 7 sources reported; search disabled with honest note)
  - `sh scripts/check-evidence.sh ui` -> PASS
  - `sh scripts/check-evidence.sh data` -> PASS
  - `sh scripts/check-evidence.sh full` -> PASS
  - `sh verify.sh` -> PASS: `bun run lint` 33 files no fixes; `bun run typecheck`; `bun test` 97 passed in 14 files; `bun run build` bundled 14 modules (`dist/server.js` 139.69 KB); `bun run accept` 28 checks + ACCEPT PASS; `sh scripts/check-evidence.sh full` PASS
  - `perf.json` -> warm local Chrome/WebKit metrics LCP 164 ms, CLS 0, INP 40 ms, FCP 164 ms, TTFB 29 ms; server timings GET / 14.4 ms, /api/opportunities 0.8 ms
- Notes: `bun run accept` refreshes live data evidence (`api-opportunities.json`, `source-status.json`, `acceptance.log`); UI evidence is refreshed by `bun run ui:check`. Both screenshots visually reviewed; product-ui `design_lint.py --style STYLE.md` reports 0 failures/0 warnings.

## Follow-up — pagination and filters
- Files: `src/render.ts`, `public/styles.css`, `src/{render,server.ui}.test.ts`, `scripts/accept.ts`, `scripts/check-evidence.sh`, `docs/evidence/hackathon-findr/{flows.json,rendered.html,check.log,design-lint.txt,desktop-dark.png,mobile-dark.png,acceptance.log}`, `README.md`, `AGENTS.md`, removed internal planning/research/process docs and obsolete prototype screenshots.
- Decisions:
  - Paginate confirmed opportunities at 15/page with `page` URL state clamped to the last available page; track switches reset page, filters round-trip through htmx partials/detail/save links | `src/render.ts`, `render.test.ts`, `server.ui.test.ts` | reversible: yes
  - Add URL-synced filters: `format=online|in-person|hybrid`, `ends=week|month`, `prize=1`, `source=<source>`; search/track/saved/travel remain; clear filters does a full reset | `render.test.ts` 4 new filter cases, `ui:check` 43-step flow | reversible: yes
  - Removed process/planning docs (`workplace-plan`, plan, context, exemplars, feature-map, mistakes, program, decisions, task3 research) and prototype screenshots; kept README/AGENTS/STYLE, operational security/config/constraints, spec/log and proof evidence | `find docs -maxdepth 3 -type f`; `check-evidence.sh full` | reversible: yes (git history)
- Checks:
  - `bun test` -> PASS 100 tests across 14 files
  - `bun run lint` -> PASS 33 files, no fixes
  - `bun run typecheck` -> PASS
  - `bun run ui:check` -> PASS design_lint 1 file 0 failures 0 warnings; desktop 1440x900 dark ok; mobile 390x844 dark ok; flow `findr-ui-smoke` ok (43 steps); screenshots reviewed
  - `bun run accept` -> PASS 29 checks + `ACCEPT PASS` (includes advanced filter controls, pagination and `GET /?page=2`)
  - `sh scripts/check-evidence.sh full` -> PASS

## Resume
- branch: `spec/hackathon-findr`
- last green check: `sh verify.sh` -> PASS (lint 33 files, typecheck, 100 tests, build, 29 acceptance checks, full evidence check) after pagination/filter follow-up
- next task: none — spec Status: done
- open question: none
