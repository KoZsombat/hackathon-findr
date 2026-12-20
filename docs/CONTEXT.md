# findr domain context

- **Opportunity**: one public hackathon/event listing in the catalog, linked to its official/organizer page and discovery source.
- **Online**: remote/digital opportunity; always primary track `online`.
- **Fly-out**: in-person or hybrid opportunity outside Hungary; primary track `flyout`. Travel support is shown only when a source explicitly states it (`covered` / `partial`), otherwise `not-stated`.
- **Hungary**: in-person or hybrid opportunity with a venue in Hungary; primary track `hungary`.
- **Needs verification**: a source-linked crawl/search hit that is future/undated but lacks a reliable date or verified parsing; never counted as a confirmed upcoming event.
- **Source status**: per-adapter `ok`, `stale`, `error` or `disabled` plus item count/timestamps.
- **Snapshot**: last successful real catalog at `data/cache/opportunities.json`, used only as a disclosed stale fallback.
- **Saved**: browser-local shortlist IDs in the `findr_saved` cookie; no account or server profile.
