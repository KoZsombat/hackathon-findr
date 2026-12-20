# Evidence — findr

Captured 2026-12-20 from the local app with live default adapters and `GOOGLE_CSE_API_KEY`/`GOOGLE_CSE_CX` unset (search honestly disabled).

## Tiers checked by `scripts/check-evidence.sh <ui|data|full>`

- `ui`: `rendered.html` static SSR snapshot; `design-lint.txt` (1 file, 0 failures, 0 warnings); `flows.json`; `desktop-dark.png` and `mobile-dark.png` (1440×900 and 390×844); `check.log` with desktop/mobile/flow results. Flows include keyboard `:focus-visible`, reduced-motion, refresh cooldown, track/search/detail/save/unsave/mobile steps. `check.mjs` fails on console errors/network failures; its runtime summary is saved in `check.log`.
- `data`: `api-opportunities.json` (live `/api/opportunities` snapshot: 195 confirmed, 2 needs verification; 97 online, 97 fly-out, 1 Hungary) and `source-status.json` (per-source ok/stale/error/disabled state, fetchedAt/lastSuccessAt, counts, Hungary state, honest search-disabled note). Sources: devpost 149, mlh 24, hackclub 14, taikai 1, hackathonhub 6, university 5, search disabled.
- `full`: `ui` + `data` + `perf.json` (warm local headless Tab Web Vitals: LCP 164 ms, CLS 0, INP 40 ms, FCP 164 ms, TTFB 29 ms; server timings included) + `acceptance.log` (28 PASS checks + `ACCEPT PASS`) + archived `prototype/desktop-1440.png` and `prototype/mobile-390.png`.

Every file must exist, be non-empty, contain no failing results, and stay ≤2 MB. `bun run accept` refreshes `api-opportunities.json`, `source-status.json` and `acceptance.log`; `bun run ui:check` refreshes UI artifacts.
