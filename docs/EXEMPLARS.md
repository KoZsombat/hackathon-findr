# Exemplars

Greenfield repo: no pre-existing golden file. Recorded before Task 1 as `Exemplar: none, asked` — user approved the Bun SSR + vendored htmx stack, `#7C5CFF` dark CommandCode-panel direction, spec and design sketch.

New patterns introduced by Task 1 become the golden files for later tasks:
- Source adapter shape: `src/sources/devpost.ts` / `src/sources/mlh.ts` (fixture-injected `fetch(ctx)`, `okResult`/`errorResult`).
- Normalization shape: `src/normalize.ts` (`RawOpportunity -> Opportunity`, `normalizeAndDedupe`, `partitionCatalog`).
- Store shape: `src/cache.ts` (`CatalogStore`, `createCatalogStore`).
- HTTP seam: `src/server.ts` (`createApp`).
