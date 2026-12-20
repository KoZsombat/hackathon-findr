# Decisions

- 2026-12-20 Use Bun 1.4.2 + TypeScript SSR + vendored htmx 2.0.11 (0BSD) with no runtime npm packages — htmx provides partial swaps without custom client JS while keeping plain links/forms as SSR fallback; revisit if Bun/htmx cannot meet UI or accessibility checks.
- 2026-12-20 Partition opportunities as Online (remote), Fly-out (in-person/hybrid outside Hungary) and Hungary (in-person/hybrid venue in Hungary), one event once — keeps the three requested lenses non-overlapping; themes remain tags.
- 2026-12-20 Live APIs + respectful university/site crawls + optional Google Programmable Search JSON API (env keys), never Google HTML scraping — balances broad coverage with terms and reliability; revisit if a source provides an official feed or keys are configured.
- 2026-12-20 Main list is confirmed future/open events; undated or unstructured crawl hits go to Needs verification with source links — avoids presenting guesses as live opportunities while retaining university coverage.
- 2026-12-20 Cache TTL 15 minutes, manual refresh cooldown 60 seconds, snapshot fallback marked stale — prevents upstream hammering and gives honest failure behavior; revisit if sources permit/require different cadence.
- 2026-12-20 Keep saved IDs in an HttpOnly SameSite=Lax cookie (`findr_saved`, ≤50 IDs), no accounts — htmx-only state without a database; revisit if cross-device sync is asked.
- 2026-12-20 Crawl configured Hungarian/university seeds with robots.txt, ≤1 req/s per host (Crawl-delay honored), capped bodies/details, SSRF/DNS checks — covers sites not in public feeds without hammering or unsafe fetches; revisit if a source publishes an official feed.
- 2026-12-20 Google Programmable Search is optional via `GOOGLE_CSE_API_KEY` + `GOOGLE_CSE_CX`; disabled with explicit reason when absent; never scrape Google HTML — safe terms-compliant search discovery; revisit when keys are configured.
- 2026-12-20 Tighten university seed keywords to hackathon terms (no generic `call|open|workshop` or location-only EELISA matches) — removes non-hackathon calls from confirmed catalog; unparsed hits still land in Needs verification only.
