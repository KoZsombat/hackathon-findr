# Constraints

## Product floor
- No accounts, notification, payments, submissions or gamification; retention stance `none`.
- Every event has a source link; never invent dates, prizes, locations, travel support or counts.
- Unverified crawl/search hits stay in **Needs verification**; stale snapshots disclose `stale` and last-success time.
- UI is dark, compact, hairline-paneled and CommandCode-panel-inspired; brand main colour `#7C5CFF` with derived accessible dark token `--main: #9177F8`; tokens live in `STYLE.md`/`public/styles.css`; no raw hex in components.
- Htmx-only interactivity; no custom client scripts. Plain links/forms must still work without htmx.
- 1440×900 and 390×844 layouts, keyboard operation, visible focus, reduced motion, named controls, 44px touch targets, no horizontal overflow.

## Data and source floor
- Allowed sources only: Devpost public API, MLH public season page, Hack Club public API, TAIKAI public GraphQL, Hackathon Hub public pages (robots permitting), configured university/organizer pages, optional Google Programmable Search JSON API.
- Identify the crawler, respect `robots.txt`, rate-limit ≤1 request/second/host, cap crawl depth/pages, timeout sources, and never bypass login/CAPTCHA or scrape Google HTML.
- All feed strings are untrusted: escape HTML, validate http(s) URLs, never render remote HTML or inline source scripts.
- `travelSupport` is `covered`/`partial` only from explicit source text; default `not-stated`.

## Engineering floor
- Bun 1.4.2; htmx pinned and vendored (never a CDN); no new runtime dependency without approval.
- Tests use recorded fixtures and injected fetch implementations; live probes live in acceptance/status evidence.
- No weakening, skipping or deleting checks to get green; spec is the arbiter.
- Secrets never enter the repo; `GOOGLE_CSE_API_KEY` and `GOOGLE_CSE_CX` are read from env only.
