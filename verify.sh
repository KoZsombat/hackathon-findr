#!/bin/sh
set -eu
cd "$(dirname "$0")"
bun run lint
bun run typecheck
bun test
bun run build
bun run accept
sh scripts/check-evidence.sh full
