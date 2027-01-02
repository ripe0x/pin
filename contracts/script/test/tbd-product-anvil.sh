#!/usr/bin/env bash
# No external RPC or keys. Requires a disposable Postgres and the normal repo dependencies.
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'kill "${av:-}" "${pg:-}" 2>/dev/null || true' EXIT
export ETH_RPC_URL=http://127.0.0.1:18545
export TBD_SEPOLIA_RPC_URL=$ETH_RPC_URL
export NEXT_PUBLIC_USE_SEPOLIA=1 NEXT_PUBLIC_TBD_REHEARSAL=1
export FOUNDRY_BROADCAST="$tmp/broadcast" FOUNDRY_CACHE_PATH="$tmp/cache"
export DATABASE_URL=postgres://tbd@127.0.0.1:15432/postgres
export TBD_DATABASE_URL=$DATABASE_URL
initdb -D "$tmp/db" -U tbd -A trust --no-locale -E UTF8 >/dev/null
postgres -k '' -D "$tmp/db" -p 15432 -h 127.0.0.1 >"$tmp/postgres.log" 2>&1 &
pg=$!
anvil --number 13000000 --chain-id 11155111 --port 18545 --silent &
av=$!
sleep 1
kill -0 "$av" && kill -0 "$pg" || exit 1
# Forge reads fee history for the ten blocks before the head.
cast rpc anvil_mine 0x10 >/dev/null
TBD_SENDER=$(cast rpc eth_accounts | node -pe 'JSON.parse(require("fs").readFileSync(0))[0]')
export TBD_SENDER
forge build src/tbd src/mount script/DeployTBDRehearsal.s.sol
# Mirror the Sepolia implementation address using the unmodified local token runtime.
cast rpc anvil_setCode 0x89046F5C1d957805140b9a79ded9d2740Bb8b231 "$(node -p "require('./out/TBD.sol/TBD.json').deployedBytecode.object")"
forge script script/DeployTBDRehearsal.s.sol --rpc-url "$ETH_RPC_URL" --sender "$TBD_SENDER" --unlocked --broadcast --slow >"$tmp/deploy"
NEXT_PUBLIC_TBD_FACTORY=$(awk '/Rehearsal factory/{print $NF}' "$tmp/deploy"|tail -1)
NEXT_PUBLIC_TBD_RENDERER=$(awk '/Renderer implementation/{print $NF}' "$tmp/deploy"|tail -1)
export NEXT_PUBLIC_TBD_FACTORY NEXT_PUBLIC_TBD_RENDERER
TBD_START_BLOCK=$(cast block-number)
export TBD_START_BLOCK
cast send --unlocked --from "$TBD_SENDER" "$NEXT_PUBLIC_TBD_FACTORY" 'setPaused(bool)' false >/dev/null
cd ../apps/web
node ../worker/src/tbd-preflight.mjs
node ../worker/src/tbd-preflight.mjs
node --import tsx scripts/tbd-smoke.mts
