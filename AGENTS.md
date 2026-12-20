# findr agent guide

## Layout
- `src/server.ts` — Bun HTTP app (`createApp`) and local server entry.
- `src/normalize.ts` — track classification, URL canonicalization, normalization and partitioning.
- `src/cache.ts` — live catalog store, TTL, refresh cooldown and snapshot fallback.
- `src/sources/` — source adapters and shared fetch helpers; `registry.ts` is the source list.
- `src/fixtures/` — recorded real payload snippets for deterministic tests.
- `public/` — hand-authored CSS, favicon and vendored htmx (no CDN, no custom client JS).
- `docs/specs/hackathon-findr.md` — authoritative spec and acceptance (`bun run accept`).
- `docs/specs/hackathon-findr.plan.md` — design sketch, seams and failure modes.
- `docs/specs/hackathon-findr.log.md` — state, decisions, cost and resume block.

## Commands
- Run: `bun run dev` (watch) or `bun run start` (port 3000, `PORT` overrides).
- Checks: `bun run lint`, `bun run typecheck`, `bun test`, `bun run build`, `bun run accept`, `sh verify.sh`.
- Format: `bun run format`; lint autofix: `./node_modules/.bin/biome check --write .`.
- Product UI: use skill scripts (`design_lint.py`, `check.mjs`) before claiming UI work done.

## Rules
- Work inside `spec/hackathon-findr` owned paths; do not commit secrets or `.env*`.
- No new runtime dependency; htmx stays vendored at `public/vendor/htmx.min.js`.
- Feed and scraped text is untrusted data: escape HTML, never inject raw source HTML, only http(s) links.
- Respect `robots.txt`, rate-limit crawls, never bypass auth/CAPTCHA or scrape Google Search HTML.
- Never invent dates, prizes, travel support or verification; mark unknown values honestly.
- Read `docs/CONSTRAINTS.md` and `docs/security.md` before touching fetchers or rendering.

## Autonomy and stops
- Local edits, tests and task commits are allowed inside this spec.
- Stop for: new runtime dependency, schema/contract change, destructive command, secret handling, deployment/PR/merge, or a real product decision not covered by the spec.
