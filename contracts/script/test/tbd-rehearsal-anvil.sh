#!/usr/bin/env bash
# Runs every step of script/tbd-sepolia-rehearsal.sh against a local Anvil
# node, with a throwaway keystore standing in for the owner and time moved
# forward where Sepolia would make you wait. Proves the rehearsal script
# itself before it is pointed at a public network.
#
#   bash script/test/tbd-rehearsal-anvil.sh
set -euo pipefail

cd "$(dirname "$0")/../.."
for tool in anvil cast forge jq python3; do
  command -v "$tool" >/dev/null || { echo "missing $tool" >&2; exit 1; }
done

PORT="${ANVIL_PORT:-18548}"
RPC="http://127.0.0.1:$PORT"
TMP="$(mktemp -d)"
ANVIL_PID=""
cleanup() {
  if [ -n "$ANVIL_PID" ]; then kill "$ANVIL_PID" 2>/dev/null || true; fi
  rm -rf "$TMP" broadcast/DeployTBD.s.sol/31337 broadcast/DeployTBDFactory.s.sol/31337
}
trap cleanup EXIT
fail() { echo "rehearsal-anvil: $*" >&2; exit 1; }

if cast chain-id --rpc-url "$RPC" >/dev/null 2>&1; then fail "port $PORT already has an RPC server"; fi
anvil --host 127.0.0.1 --port "$PORT" --chain-id 31337 --silent >"$TMP/anvil.log" 2>&1 &
ANVIL_PID=$!
for _ in $(seq 1 40); do
  kill -0 "$ANVIL_PID" 2>/dev/null || fail 'Anvil exited before becoming ready'
  if [ "$(cast chain-id --rpc-url "$RPC" 2>/dev/null || true)" = 31337 ]; then break; fi
  sleep 0.25
done

mkdir "$TMP/owner"
cast wallet new "$TMP/owner" owner --unsafe-password owner-pw >/dev/null 2>&1
OWNER="$(cast wallet address --keystore "$TMP/owner/owner" --password owner-pw)"
cast rpc anvil_setBalance "$OWNER" 0x8ac7230489e80000 --rpc-url "$RPC" >/dev/null

export TBD_REHEARSAL_RPC="$RPC" TBD_REHEARSAL_DIR="$TMP/state" TBD_REHEARSAL_OWNER_ADDRESS="$OWNER"
export TBD_REHEARSAL_OWNER_KEYSTORE="$TMP/owner/owner" TBD_REHEARSAL_OWNER_PASSWORD=owner-pw
step() {
  bash script/tbd-sepolia-rehearsal.sh "$1" >"$TMP/$1.out" 2>&1 || { cat "$TMP/$1.out" >&2; fail "step $1 failed"; }
}
# Run a step that dies right after its n-th transaction, then run it again.
# The second run must send only what is left and pass every check.
broken_then_step() {
  if TBD_REHEARSAL_STOP_AFTER="$2" bash script/tbd-sepolia-rehearsal.sh "$1" >"$TMP/$1.broken.out" 2>&1; then
    fail "step $1 did not stop at transaction $2"
  fi
  grep -q "stopped after transaction $2" "$TMP/$1.broken.out" || { cat "$TMP/$1.broken.out" >&2; fail "step $1 stopped for another reason"; }
  step "$1"
  grep -q "already sent, checking again" "$TMP/$1.out" || fail "step $1 sent a transaction twice"
  done_ok "$1"
}
done_ok() { grep -q "== $1: ok" "$TMP/$1.out" || { cat "$TMP/$1.out" >&2; fail "step $1 did not finish"; }; }
forward() {
  cast rpc evm_increaseTime "$1" --rpc-url "$RPC" >/dev/null
  cast rpc evm_mine --rpc-url "$RPC" >/dev/null
}

if bash script/tbd-sepolia-rehearsal.sh create >"$TMP/early.out" 2>&1; then fail "create ran before the factory existed"; fi
grep -q "run the 'factory' step first" "$TMP/early.out" || fail "a step out of order gave no hint"

step wallets
done_ok wallets
broken_then_step fund 2
step factory
done_ok factory
step grace
done_ok grace
step create
done_ok create
broken_then_step activate 1
broken_then_step mint 2

# A step that already ran sends nothing the second time.
step mint
grep -q "already ran" "$TMP/mint.out" || fail "mint ran twice"

# Before the window closes, finalize waits and sends nothing.
step finalize
grep -q "The window is still open" "$TMP/finalize.out" || fail "finalize did not wait for the window"
forward 901
broken_then_step finalize 3
broken_then_step stream 2
broken_then_step complete 1

# Before the grace is over, the day two step waits and sends nothing.
step after
grep -q "Exits are open for another" "$TMP/after.out" || fail "day two did not wait for the grace"
forward 86400
broken_then_step after 5
broken_then_step settings 2
step sweep
done_ok sweep
step status
grep -q "project state: 6" "$TMP/status.out" || fail "status does not show the project ended"
if grep -q "FAILED" "$TMP/state/log.txt"; then fail "the log records a failure"; fi

[ -z "${VERBOSE:-}" ] || cat "$TMP/state/log.txt"
echo "rehearsal-anvil: ok ($(grep -c '  ok  ' "$TMP/state/log.txt") checks)"
