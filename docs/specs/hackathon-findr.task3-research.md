# Task 3 source research (scout findings, 2026-12-20)

## Upcoming Hungarian finding
- **Stoczek Revisited – At the city – BME Campus crossroads** / BME Campus Crossroads Challenge, **9–11 Feb 2027**, Budapest BME, in-person, Hungary track.
  - Official: `https://epitesz.bme.hu/en/portfolio/stoczek-revisited-hackathon-2027/` (HU: `https://epitesz.bme.hu/portfolio/at-the-city-bme-campus-crossroads-a-bertalan-lajos-utca-kornyekenek-jovoje/`)
  - Structured: `https://eelisa.eu/events/bme-campus-crossroads/` (JSON-LD `Event`, startDate `2027-02-09`)
  - Application deadline **16 Nov 2026** already passed; show as upcoming event with deadline note, do not claim registration is open.
- No other confirmed upcoming Hungarian hackathons found. GDE 2027 is unconfirmed (third-party only); recurring events lack 2027 dates. Do not add unconfirmed events as confirmed.
- ELTE `/esemeny` is JS shell and robots disallows query strings; only `https://www.elte.hu/innovacio/hallgatoi/intezmenyi` yields undated leads.

## Bounded `sites.json` seed set (~10)
1. `https://eelisa.eu/news-events/` or `/events/` — Event JSON-LD; filter Budapest/BME/Hungary/hackathon; cap detail fetches.
2. `https://epitesz.bme.hu/en/news-and-opportunities/` — WP archive links to `/en/portfolio/...`; prose dates; keyword `hackathon|call|open|workshop`; cap candidates.
3. `https://vik.bme.hu/esemenyek` — list `h3 > a[href^="/esemenyek/"]` + Hungarian dates; keyword filter.
4. `https://www.hit.bme.hu/news` — list titles with `(YYYY-MM-DD)`; detail prose dates; keyword `hackathon|hackaton`.
5. `https://uni-obuda.hu/wp-json/tribe/events/v1/events?start_date=2026-12-20&per_page=50` — TEC REST JSON (`events[]`, start_date/end_date/timezone/url/venue/categories); dynamic start_date in code only.
6. `https://amk.uni-obuda.hu/wp-json/tribe/events/v1/events?start_date=2026-12-20&per_page=50` — same TEC JSON.
7. `https://www.aut.bme.hu/News/PressRoom` — ASP.NET list/detail; prose `Kezdés:`/`Befejezés:`/`Helyszín:`; keyword.
8. `https://www.uni-corvinus.hu/events/?lang=en` — HTML event cards `[href*="/post/event/"]` + date text; robots allows.
9. `https://www.elte.hu/innovacio/hallgatoi/intezmenyi` — static prose; undated leads → Needs verification only.
10. `https://luma.com/bme-robotics` — Next.js; parse linked event pages' Event JSON-LD only, very low rate; currently likely empty.

Optional swaps: `crafthub.events/hackathons/`, `harmanhackathon.amk.uni-obuda.hu/`, `szentjozsef.jezsuita.hu/szent-jozsef-hackathon/`, `gde.hu/hirek`, `ktk.pte.hu/en/cal/bedc/programs/international-hackathon`, `mik.uni-pannon.hu/kari-elet/hirek`.

Robots notes: epitesz/vik no robots (allowed); eelisa allow; www.aut allows `/News/...`; uni-obuda/amk allow; corvinus allows `/events/?lang=en`; ELTE disallows `/*?*`; luma only Googlebot group, keep low rate; `www.hit.bme.hu` needs `www.`.

## Search queries (official Google CSE JSON API only; env keys)
`GOOGLE_CSE_API_KEY` + `GOOGLE_CSE_CX`; endpoint `https://www.googleapis.com/customsearch/v1?key=...&cx=...&q=...&num=10`; missing keys → disabled reason; cap queries/items; no Google HTML scraping.
Core set: `hackathon Magyarország 2027`; `hackathon Budapest 2027`; `hackathon 2027 egyetem hallgatók jelentkezés`; `hackathon 2027 site:bme.hu`; `hackathon 2027 site:uni-obuda.hu OR site:nik.uni-obuda.hu OR site:amk.uni-obuda.hu`; `hackathon 2027 site:elte.hu OR site:inf.elte.hu`; `hackathon 2027 site:uni-corvinus.hu`; `hackathon 2027 site:eelisa.eu BME OR Budapest`; `hackathon 2027 site:luma.com Budapest OR Hungary`; `hackathon 2027 site:crafthub.events`; `hackathon 2027 site:startuphungary.io`; regional `hackathon 2027 Szeged OR Debrecen OR Pécs OR Győr OR Miskolc`; `"versenyfelhívás" OR "ötletverseny" hackathon 2027`.

## Parsing rules and risks
- Use Event JSON-LD where present (eelisa.eu, AMK archive, Luma events); prose parsing elsewhere.
- Hungarian/English month maps + en-dash ranges; if date not confidently parsed → `verification: unverified`, no invented `startsAt` → Needs verification.
- Strict `now` filtering; past 2026 pages must not appear as confirmed upcoming.
- Respect robots, identify crawler UA, ≤1 req/s per host, cap listing + detail fetches, reject non-http(s)/private hosts.
- Keyword filters: `hackathon|hackathonok|hackaton|hack|verseny|ötletverseny|HackNight`.
- Keep registration deadline separate from event dates; Stoczek is upcoming but application closed.
