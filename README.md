# findr

Hackathon finder for online, fly-out (international in-person) and Hungarian opportunities. Dark, compact, CommandCode-panel-inspired interface built with server-rendered Bun + TypeScript and vendored htmx.

## Run

```bash
bun install
bun run start      # http://localhost:3000
```

Optional env (see `docs/configuration.md`): `GOOGLE_CSE_API_KEY` + `GOOGLE_CSE_CX` enable official search-backed discovery; without them the app uses public feeds and configured site crawls and reports search as disabled.

## Checks

```bash
bun run lint
bun run typecheck
bun test
bun run build
bun run accept
sh verify.sh
```

Spec: `docs/specs/hackathon-findr.md` · plan: `docs/specs/hackathon-findr.plan.md` · log: `docs/specs/hackathon-findr.log.md`.
