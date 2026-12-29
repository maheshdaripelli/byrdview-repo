#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

export BYRDVIEW_ENV="${BYRDVIEW_ENV:-local}"
export BYRDVIEW_PORT="${BYRDVIEW_PORT:-4173}"
export BYRDVIEW_DATABASE_URL="${BYRDVIEW_DATABASE_URL:-postgres://byrdview:byrdview@127.0.0.1:5432/byrdview}"
export BYRDVIEW_REDIS_URL="${BYRDVIEW_REDIS_URL:-redis://127.0.0.1:6379}"

exec node apps/api/src/owner-slice/start.mjs
