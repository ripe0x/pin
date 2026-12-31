#!/usr/bin/env bash
# Run the real app with an isolated database. All senders stay in their browser wallets.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${TBD_DATABASE_URL:?Set a dedicated empty rehearsal PostgreSQL URL}"
: "${TBD_SEPOLIA_RPC_URL:?Set a Sepolia endpoint with historical logs}"
[[ -f .env.tbd-rehearsal ]] || { echo "Run contracts/script/tbd-fast.sh record after deploying"; exit 1; }
export DATABASE_URL="$TBD_DATABASE_URL"
export NEXT_PUBLIC_USE_LOCAL_RPC=0 NEXT_PUBLIC_TBD_EXAMPLES=""
node --env-file=.env.tbd-rehearsal apps/worker/src/tbd-preflight.mjs
node --env-file=.env.tbd-rehearsal --experimental-strip-types apps/worker/src/tbd-rehearsal.ts &
worker=$!
trap 'kill "$worker" 2>/dev/null || true' EXIT
cd apps/web
node --env-file=../../.env.tbd-rehearsal node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port "${PORT:-3000}"
