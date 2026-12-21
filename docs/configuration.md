# Configuration

All configuration is optional env-only; never commit real secret values. Local secret files are ignored and never read by tooling.

| Variable | Purpose | Default |
| --- | --- | --- |
| `PORT` | Local HTTP server port | `3000` |
| `FINDR_SNAPSHOT_PATH` | Real snapshot file for stale fallback | `data/cache/opportunities.json` |
| `GOOGLE_CSE_API_KEY` | Official Google Programmable Search JSON API key; without it search discovery is `disabled: missing config` | unset |
| `GOOGLE_CSE_CX` | Programmable Search engine id | unset |
| `CLOUDFLARE_TUNNEL_TOKEN` | Cloudflare Tunnel token for the `cloudflared` compose service | unset |
| `COMPOSE_PROFILES` | Compose mode switch: unset for app-only dev mode, `tunnel` to include `cloudflared` | unset |

`compose.yaml` reads every variable above from the shell or a local `.env` file in the project root (never commit it). Set `COMPOSE_PROFILES=tunnel` to run `cloudflared`; its ingress is configured in the Cloudflare dashboard and must point at `http://app:3000` (adjust if `PORT` is overridden).
