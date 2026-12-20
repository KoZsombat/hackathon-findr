# Configuration

All configuration is optional env-only; never commit real secret values. Local secret files are ignored and never read by tooling.

| Variable | Purpose | Default |
| --- | --- | --- |
| `PORT` | Local HTTP server port | `3000` |
| `FINDR_SNAPSHOT_PATH` | Real snapshot file for stale fallback | `data/cache/opportunities.json` |
| `GOOGLE_CSE_API_KEY` | Official Google Programmable Search JSON API key; without it search discovery is `disabled: missing config` | unset |
| `GOOGLE_CSE_CX` | Programmable Search engine id | unset |
