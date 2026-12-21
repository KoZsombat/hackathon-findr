# findr

Hackathon finder for online, fly-out (international in-person) and Hungarian opportunities. Dark, compact, CommandCode-panel-inspired interface built with server-rendered Bun + TypeScript and vendored htmx. Results paginate 15 per page with search, format, ending window, source, prize, travel-support, not-started-yet and saved filters.

## Run

```bash
bun install
bun run start      # http://localhost:3000
```

Optional env (see `docs/configuration.md`): `GOOGLE_CSE_API_KEY` + `GOOGLE_CSE_CX` enable official search-backed discovery; without them the app uses public feeds and configured site crawls and reports search as disabled.

## Docker

Mode is selected by the `COMPOSE_PROFILES` env variable (shell or `.env`):

```bash
docker compose up --build
```

- `COMPOSE_PROFILES` unset/empty → dev mode: app only, listens on `http://127.0.0.1:${PORT:-3000}`; no Cloudflare token needed.
- `COMPOSE_PROFILES=tunnel` → app + `cloudflared` (`.env` also needs `CLOUDFLARE_TUNNEL_TOKEN`); the tunnel's public hostname routes to `http://app:3000`.

## Checks

```bash
bun run lint
bun run typecheck
bun test
bun run build
bun run accept      # live end-to-end checks
bun run ui:check    # browser check + screenshots (writes local artifacts under docs/evidence/hackathon-findr/)
sh verify.sh        # lint, typecheck, tests, build and live acceptance
```

Operational notes: `docs/configuration.md`, `docs/security.md`, `docs/CONSTRAINTS.md`.
