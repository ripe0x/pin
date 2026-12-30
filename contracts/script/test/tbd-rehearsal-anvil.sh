#!/usr/bin/env bash
# Local rehearsal of immediate, shortened and natural endings.
#   bash script/test/tbd-rehearsal-anvil.sh
set -euo pipefail

cd "$(dirname "$0")/../.."
for tool in anvil cast forge jq python3; do
  command -v "$tool" >/dev/null || { echo "missing $tool" >&2; exit 1; }
done

PORT="${ANVIL_PORT:-18548}"
RPC="http://127.0.0.1:$PORT"
for dir in broadcast/DeployTBD{,Factory}.s.sol/31337; do
  [ ! -e "$dir" ] || { echo "use a fresh checkout to preserve $dir" >&2; exit 1; }
done
TMP="$(mktemp -d)"
ANVIL_PID=""
cleanup() {
  if [ -n "$ANVIL_PID" ]; then kill "$ANVIL_PID" 2>/dev/null || true; fi
  if [ -f "$TMP/record.backup" ]; then cp "$TMP/record.backup" deployments.anvil.json; else rm -f deployments.anvil.json; fi
  rm -rf "$TMP" broadcast/DeployTBD.s.sol/31337 broadcast/DeployTBDFactory.s.sol/31337
}
[ ! -f deployments.anvil.json ] || cp deployments.anvil.json "$TMP/record.backup"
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

# The owner is the node's first account, unlocked, the way the local deploy
# target signs. Five other disposable accounts take the remaining roles.
OWNER=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
RECORD=deployments.anvil.json

export TBD_REHEARSAL_RPC="$RPC" TBD_REHEARSAL_OWNER_ADDRESS="$OWNER" TBD_REHEARSAL_OWNER_UNLOCKED=1
OUT="$TMP"
step() {
  bash script/tbd-sepolia-rehearsal.sh "$@" >"$OUT/$1.out" 2>&1 || { cat "$OUT/$1.out" >&2; fail "step $1 failed"; }
}
# Run a step that dies right after its n-th transaction, then run it again.
# The second run must send only what is left and pass every check.
broken_then_step() {
  if TBD_REHEARSAL_STOP_AFTER="$2" bash script/tbd-sepolia-rehearsal.sh "$1" >"$OUT/$1.broken.out" 2>&1; then
    fail "step $1 did not stop at transaction $2"
  fi
  grep -q "stopped after transaction $2" "$OUT/$1.broken.out" || { cat "$OUT/$1.broken.out" >&2; fail "step $1 stopped for another reason"; }
  step "$1"
  grep -q "already sent, checking again" "$OUT/$1.out" || fail "step $1 sent a transaction twice"
  done_ok "$1"
}
done_ok() { grep -q "== $1: ok" "$OUT/$1.out" || { cat "$OUT/$1.out" >&2; fail "step $1 did not finish"; }; }
forward() {
  cast rpc evm_increaseTime "$1" --rpc-url "$RPC" >/dev/null
  cast rpc evm_mine --rpc-url "$RPC" >/dev/null
}

# Use a separate session for rejected attachments. A failed check must not
# leave the factory available to later steps or start a deployment.
reject_existing() {
  local dir="$OUT/rejected-$1"
  if TBD_REHEARSAL_DIR="$dir" bash script/tbd-sepolia-rehearsal.sh factory --existing >"$dir.out" 2>&1; then
    fail "accepted $1"
  fi
  grep -q "$2" "$dir.out" || { cat "$dir.out"; fail "unexpected failure for $1"; }
  [ ! -e "$dir/factory.started" ] || fail "attachment tried to deploy"
  if grep -Eq '^(IMPL|RIMPL|FACTORY|GAS_MULT|DONE_factory)=' "$dir/state"; then fail "saved $1"; fi
}

# Reproduce the standalone Sepolia deployment followed by a fresh rehearsal.
attach_existing() {
  local before factory
  RPC_URL="$RPC" GAS_ESTIMATE_MULTIPLIER=160 bash script/deploy-tbd.sh anvil >"$OUT/standalone.log"
  before="$(cast nonce "$OWNER" --rpc-url "$RPC")"
  factory="$(jq -er .tbdFactory "$RECORD")"
  mv "$RECORD" "$OUT/original.json"
  reject_existing missing 'missing or malformed input'
  jq '.chainId = 1' "$OUT/original.json" >"$RECORD"
  reject_existing chain 'deployment record chain mismatch'
  jq '.txHashes.tbdFactory = .txHashes.tbdImplementation' "$OUT/original.json" >"$RECORD"
  reject_existing receipt 'TBDFactory receipt address mismatch'
  jq '.tbdFactoryDeployBlock += 1' "$OUT/original.json" >"$RECORD"
  reject_existing block 'first deployment block mismatch'
  cp "$OUT/original.json" "$RECORD"
  GAS_ESTIMATE_MULTIPLIER=0 reject_existing gas 'invalid gas multiplier'
  step factory --existing
  done_ok factory
  grep -q "^FACTORY=$factory$" "$TBD_REHEARSAL_DIR/state" || fail "wrong factory attached"
  grep -q '^GAS_MULT=160$' "$TBD_REHEARSAL_DIR/state" || fail "deployment gas multiplier lost"
  step factory --existing
  grep -q 'already ran' "$OUT/factory.out" || fail "attachment did not persist"
  [ ! -e "$TBD_REHEARSAL_DIR/factory.started" ] || fail "attachment ran deployment"
  [ "$(cast nonce "$OWNER" --rpc-url "$RPC")" = "$before" ] || fail "attachment sent a transaction"
  cmp "$RECORD" "$OUT/original.json" || fail "attachment modified the record"
}

# Confirm both possible deadlines using separate campaigns.
rehearse() {
  local grace="$1" stream="$2"
  OUT="$TMP/out-$grace-$stream"
  mkdir "$OUT"
  export TBD_REHEARSAL_DIR="$TMP/state-$grace-$stream" TBD_REHEARSAL_GRACE="$grace" TBD_REHEARSAL_STREAM="$stream"

  if bash script/tbd-sepolia-rehearsal.sh create >"$OUT/early.out" 2>&1; then fail "create ran before the factory existed"; fi
  grep -q "run the 'factory' step first" "$OUT/early.out" || fail "a step out of order gave no hint"

  if bash script/tbd-sepolia-rehearsal.sh fund >"$OUT/fund-early.out" 2>&1; then fail "fund ran before verification"; fi
  grep -q "run the 'factory' step first" "$OUT/fund-early.out" || fail "fund skipped factory check"
  if [ "$grace" = 0 ]; then
    before="$(cast nonce "$OWNER" --rpc-url "$RPC")"
    TBD_REHEARSAL_STOP_FACTORY=1 bash script/tbd-sepolia-rehearsal.sh factory >"$OUT/interrupted" 2>&1 && fail "expected factory interruption"
    grep -q "stopped before recording" "$OUT/interrupted" || { cat "$OUT/interrupted"; fail "wrong interruption"; }
  fi
  if [ "$stream" = 604800 ]; then
    attach_existing
  else
    step factory
    done_ok factory
  fi
  if [ "$grace" = 0 ]; then
    eq_nonce="$(cast nonce "$OWNER" --rpc-url "$RPC")"
    [ "$eq_nonce" = "$((before+3))" ] || fail "duplicate factory deployment"
  fi
  [ "$(jq -r .tbdFactory "$RECORD")" != null ] || fail "the factory step left no deploy record"
  step wallets
  done_ok wallets
  broken_then_step fund 2
  step grace
  done_ok grace
  if bash script/tbd-sepolia-rehearsal.sh create >"$OUT/paused.out" 2>&1; then fail "create skipped unpause"; fi
  grep -q "run the 'unpause' step first" "$OUT/paused.out" || fail "missing unpause instruction"
  broken_then_step unpause 1
  if [ "$stream" = 604800 ]; then reject_existing open 'creation paused before rehearsal'; fi
  if [ "$grace" = 0 ]; then
    TBD_REHEARSAL_STOP_CREATE=create-a bash script/tbd-sepolia-rehearsal.sh create >"$OUT/interrupted" 2>&1 && fail "expected project interruption"
    [ "$?" = 9 ] || { cat "$OUT/interrupted"; fail "unexpected project interruption"; }
  fi
  step create
  done_ok create
  broken_then_step activate 1
  local short factory
  short="$(grep '^TOKEN_B=' "$TBD_REHEARSAL_DIR/state" | cut -d= -f2)"
  factory="$(jq -er .tbdFactory "$RECORD")"
  [ "$(cast call "$short" 'windowLength()(uint64)' --rpc-url "$RPC" | cut -d ' ' -f 1)" = 1800 ] || fail "wrong short window"
  if [ "$grace" = 0 ]; then forward 301; fi
  broken_then_step mint 2
  # A step that already ran sends nothing the second time.
  step mint
  grep -q "already ran" "$OUT/mint.out" || fail "mint ran twice"

  # The early copies sold out, so nothing has to be waited for.
  broken_then_step finalize 1
  broken_then_step stream 2
  forward 60
  broken_then_step complete 1
  if [ "$grace" != 0 ]; then
    grep -q 'paid exit during grace' "$OUT/complete.out" || fail "missing paid exit"
    remaining="$(awk '/Remaining seconds/ {print $NF}' "$OUT/complete.out")"
    if [ "$stream" = "$grace" ]; then
      [ "$remaining" -lt "$grace" ] || fail "natural end should arrive first"
    else
      [ "$remaining" = "$grace" ] || fail "missing full grace"
    fi
    # With a grace, the next step waits for it and sends nothing.
    step after
    grep -q "Exits are open for another" "$OUT/after.out" || fail "the after step did not wait for the grace"
    forward "$grace"
  fi
  broken_then_step after 5
  broken_then_step settings 2
  [ "$(cast call "$factory" 'paused()(bool)' --rpc-url "$RPC")" = true ] || fail "settings reopened creation"
  [ ! -e "$TBD_REHEARSAL_DIR/tx/settings-3.json" ] || fail "unexpected third owner transaction"
  if [ "$stream" = 604800 ]; then reject_existing used 'no projects before the rehearsal'; fi

  if [ "$grace" = 0 ]; then
    # The short project's window is still open: the step waits and sends nothing.
    step failed
    grep -q "window is open for another" "$OUT/failed.out" || { cat "$OUT/failed.out" >&2; fail "the failed step did not wait for the window"; }
    forward 1801
  fi
  broken_then_step failed 1
  broken_then_step sweep 1
  [ "$(cast call "$factory" 'paused()(bool)' --rpc-url "$RPC")" = true ] || fail "rehearsal ended open"
  for w in creator artist payout collector1 collector2; do
    address="$(grep "^wallet_$w=" "$TBD_REHEARSAL_DIR/state" | cut -d= -f2)"
    initial="$(grep "^initial_$w=" "$TBD_REHEARSAL_DIR/state" | cut -d= -f2)"
    python3 -c "assert $(cast balance "$address" --rpc-url "$RPC") >= $initial"
  done
  step status
  grep -q "project state: 6" "$OUT/status.out" || fail "status does not show the project ended"
  if grep -q "FAILED" "$TBD_REHEARSAL_DIR/log.txt"; then fail "the log records a failure"; fi
  CHECKS=$((CHECKS + $(grep -c '  ok  ' "$TBD_REHEARSAL_DIR/log.txt")))
}

CHECKS=0
rehearse 0 259200
grep -q "ended in the same block" "$TMP/out-0-259200/complete.out" || fail "a zero grace did not end exits at once"
rehearse 259200 604800
rehearse 259200 259200

[ -z "${VERBOSE:-}" ] || cat "$TMP"/state-*/log.txt
echo "rehearsal-anvil: ok ($CHECKS checks)"
