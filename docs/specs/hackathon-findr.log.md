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

## Resume
- branch: `spec/hackathon-findr`
- last green check: `bun run lint && bun run typecheck && bun test` -> PASS (29 passed) after Task 1
- next task: Task 2 — prototype/style lock/htmx UI (run bounded Re-grill task 2 after prototype)
- open question: none
