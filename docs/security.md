# Security notes

## Untrusted input
- Adapter payloads, scraped HTML and search results are untrusted. Parse defensively, escape every string on render (including attributes), and reject non-http(s) URLs before building links.
- Never inject source descriptions as raw HTML; store plain text only. Normalize/strip whitespace and cap field lengths in normalizers.
- Validate `track`, `q` length, `format`, `ends`, `source`, `prize`, `page` and ids at route boundaries; clamp unexpected values.

## Outbound fetching and SSRF
- Source endpoints are fixed allowlisted HTTPS URLs in code/config (`src/sources/sites.json` is reviewed, not user input).
- For crawled/search result URLs, allow only `http:`/`https:`, reject localhost and private/link-local IP literals and `file:`/`data:` schemes, and cap redirects. Keep timeouts (10 s default) and per-host rate limit (≤1 req/s).
- Respect `robots.txt` for crawler paths; send an identifying User-Agent; never attempt authenticated pages, CAPTCHA bypass or Google HTML scraping.
- Never scrape Google Search HTML; optional search uses the official Google Programmable Search JSON API with env credentials.

## Headers and browser state
- Responses set `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`; HTML routes set a Content-Security-Policy: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`.
- External links use `rel="noopener noreferrer"` and `target="_blank"` only where appropriate.
- Saved cookie: `findr_saved`, `HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`, ≤50 validated IDs; add `Secure` when the request is HTTPS. No secrets or PII in cookies.
- No database; snapshot at `data/cache/opportunities.json` contains only public opportunity data and is gitignored.

## Secrets
- Env keys only: `GOOGLE_CSE_API_KEY`, `GOOGLE_CSE_CX`. Never read/log `.env*`, and never paste secret values into issues, logs or prompts.
