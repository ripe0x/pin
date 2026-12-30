#!/usr/bin/env bash
# TBD rehearsal on Sepolia, one step at a time, through the real deploy
# scripts with real signatures. Every step checks what it did against chain
# state and stops on the first difference.
#
#   bash script/tbd-sepolia-rehearsal.sh <step>
#
# Steps in order. The full rehearsal waits for the exit deadline.
#   factory    verify the existing Sepolia deployment (Anvil deploys unless --existing)
#   wallets    check dedicated Sepolia accounts for creator, artist, payout and two collectors
#   fund       the owner sends test ETH to the creator, who passes it on
#   grace      the owner sets the exit grace for the projects below
#   unpause    the owner opens creation to everyone
#   create     the creator creates two projects for the artist: one to fund, one to fail
#   activate   the artist activates both and names the payout
#   mint       early copies, one of them bought for someone else
#   finalize   the early copies sold out, so the raise settles at once and streams
#   stream     an exit, a remint, a paid burn, a note, an artwork
#   complete   the artist marks the work done
#   after      exits are closed, the artist claims the rest, public sale, locks
#   settings   restore the three-day grace and leave creation paused
#   failed     the second project missed its minimum: full refund
#   sweep      the throwaway wallets send what is left back to the owner
# Any time:
#   status     where things stand
#
# The default is a seven-day stream with three days of grace. Set
# TBD_REHEARSAL_STREAM and TBD_REHEARSAL_GRACE in seconds before grace.
# Sepolia uses existing tbd-<role> accounts with interactive signing.
# Anvil uses its local disposable accounts. No new keys are written.
#
# This script refuses mainnet. Nothing here deploys to mainnet.
set -euo pipefail
umask 077

cd "$(dirname "$0")/.."
for tool in cast forge jq python3; do
  command -v "$tool" >/dev/null || { echo "missing $tool" >&2; exit 1; }
done

STEP="${1:-}"
if [ "$#" -gt 1 ] && ! { [ "$#" = 2 ] && [ "$STEP" = factory ] && [ "$2" = --existing ]; }; then
  echo "expected a step or factory --existing" >&2
  exit 1
fi
RPC="${TBD_REHEARSAL_RPC:-https://sepolia.gateway.tenderly.co}"
DIR="${TBD_REHEARSAL_DIR:-$HOME/.tbd-sepolia-rehearsal}"
STATE="$DIR/state"
LOG="$DIR/log.txt"
OWNER="${TBD_REHEARSAL_OWNER_ADDRESS:-0xcb43078C32423F5348Cab5885911C3B5faE217F9}"
FEE_TO=0xea194A186EBe76A84E2B2027f5f23F81939c05AD
# On a local node the owner is one of the node's own unlocked accounts.
if [ -n "${TBD_REHEARSAL_OWNER_UNLOCKED:-}" ]; then
  OWNER_SIGNER=(--unlocked)
else
  OWNER_SIGNER=(--account ripe0x)
fi

PRICE=1000000000000000
FLOOR=2000000000000000
PUBLIC_PRICE=3000000000000000
FEE=30000000000000
ADVANCE=400000000000000
LOCKED=570000000000000
# The first project sells out early. Allow 30 minutes to sign and mine
# the short project's purchase after activation.
WINDOW=86400
SHORT_WINDOW=1800
LAUNCH_GRACE=259200

mkdir -p "$DIR"
touch "$STATE" "$LOG"
say() { echo "$*" | tee -a "$LOG"; }
fail() { say "FAILED ($STEP): $*"; exit 1; }
eq() { [ "$1" = "$2" ] || fail "$3: got $1, expected $2"; say "  ok  $3"; }
get() { grep -E "^$1=" "$STATE" | tail -1 | cut -d= -f2- || true; }
put() { echo "$1=$2" >>"$STATE"; }
need() {
  local v
  v="$(get "$1")"
  [ -n "$v" ] || { echo "run the '$2' step first" >&2; exit 1; }
  echo "$v"
}
once() { if [ -n "$(get "DONE_$STEP")" ] && [ -z "${TBD_REHEARSAL_FORCE:-}" ]; then say "'$STEP' already ran. Nothing sent."; exit 0; fi; }
finish() { put "DONE_$STEP" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"; say "== $STEP: ok"; }
# Reads are retried, because a public RPC drops a request now and then.
retry() {
  local i
  for i in 1 2 3 4 5; do
    if "$@"; then return 0; fi
    sleep $((i * 2))
  done
  return 1
}
# After a transaction, every read is pinned to that transaction's block, so
# a step that stopped half way gives the same answers when it is run again.
BLOCK=""
call() { retry cast call "$@" ${BLOCK:+--block "$BLOCK"} --rpc-url "$RPC" | cut -d ' ' -f 1; }
balance() { retry cast balance "$1" ${2:+--block "$2"} --rpc-url "$RPC"; }
# What the last transaction's block added to an address.
gained() { calc "$(balance "$1" "$BLOCK") - $(balance "$1" "$((BLOCK - 1))")"; }
now() { retry cast block latest --field timestamp --rpc-url "$RPC"; }
utc() { python3 -c "import datetime; print(datetime.datetime.fromtimestamp($1, datetime.timezone.utc).strftime('%Y-%m-%d %H:%M UTC'))"; }
addr() { need "wallet_$1" wallets; }
wallet_args() {
  if [ "$CHAIN" = 31337 ]; then
    SIGNER=(--unlocked)
  else
    SIGNER=(--account "tbd-$1")
  fi
}
calc() { python3 -c "print($1)"; }

# Every receipt is kept. Running a step again never sends a transaction
# that already went through: it reads the kept receipt and checks again.
mkdir -p "$DIR/tx"
N=0
REPLAY=""
if ls "$DIR/tx/$STEP-"* >/dev/null 2>&1; then REPLAY=1; fi
# Checks that only make sense before the step's first transaction.
first_time() { [ -n "$REPLAY" ] || "$@"; }
settle() {
  eq "$(printf '%s\n' "$RECEIPT" | jq -r '.status')" 0x1 "sent: $1"
  BLOCK="$(calc "int('$(printf '%s\n' "$RECEIPT" | jq -r '.blockNumber')', 16)")"
  for _ in $(seq 1 60); do
    [ "$(retry cast block-number --rpc-url "$RPC")" -ge "$BLOCK" ] && break
    sleep 1
  done
  TS="$(retry cast block "$BLOCK" --field timestamp --rpc-url "$RPC")"
  GAS_COST="$(calc "int('$(printf '%s\n' "$RECEIPT" | jq -r '.gasUsed')', 16) * int('$(printf '%s\n' "$RECEIPT" | jq -r '.effectiveGasPrice')', 16)")"
}
# Send once, keep the receipt. `$1` is the label, the rest is the cast send line.
deliver() {
  local label="$1" file hash block_hash sender
  shift
  N=$((N + 1))
  file="$DIR/tx/$STEP-$N.json"
  sender="${!#}"
  if [ -f "$file.sending" ]; then
    eq "$(cat "$file.sending")" "$sender $label" "original transaction intent"
  fi
  if [ -s "$file" ]; then
    hash="$(jq -er .transactionHash "$file")"
    block_hash="$(jq -er .blockHash "$file")"
    RECEIPT="$(retry cast receipt "$hash" --async --json --rpc-url "$RPC")"
    eq "$(printf '%s' "$RECEIPT" | jq -er .blockHash)" "$block_hash" "receipt remains in original block"
    say "  already sent, checking again: $label"
  else
    # A dropped response is ambiguous. Never repeat the send automatically.
    (set -C; echo "$sender $label" >"$file.sending") || fail "reconcile $file.sending with the signer and chain before retrying"
    RECEIPT="$(cast send "$@" --rpc-url "$RPC" --json)"
    [ "$(printf '%s\n' "$RECEIPT" | jq -r '.status')" = 0x1 ] || fail "the transaction reverted: $label"
    printf '%s\n' "$RECEIPT" >"$file.tmp"
    mv "$file.tmp" "$file"
    # Test hook: stop as if the connection dropped right after this transaction.
    if [ "${TBD_REHEARSAL_STOP_AFTER:-0}" = "$N" ]; then say "stopped after transaction $N (test hook)"; exit 9; fi
  fi
  eq "$(printf '%s' "$RECEIPT" | jq -r '.from|ascii_downcase')" "$(echo "$sender" | tr A-F a-f)" "receipt sender"
  eq "$(printf '%s' "$RECEIPT" | jq -r '.to|ascii_downcase')" "$(echo "$1" | tr A-F a-f)" "receipt recipient"
  settle "$label"
}
# send <wallet> <to> <signature> [args...]
send() {
  local who="$1"
  shift
  wallet_args "$who"
  deliver "$who: $*" "$@" "${SIGNER[@]}" --from "$(addr "$who")"
}
send_owner() {
  [ -s "$DIR/tx/$STEP-$((N + 1)).json" ] || say "  the owner signs: $*"
  deliver "owner: $*" "$@" "${OWNER_SIGNER[@]}" --from "$OWNER"
}
# refused <from address> <to> <signature> [args...]: the call must revert.
refused() {
  local from="$1" err i
  shift
  for i in 1 2 3; do
    if err="$(cast call "$@" --from "$from" ${BLOCK:+--block "$BLOCK"} --rpc-url "$RPC" 2>&1 >/dev/null)"; then
      fail "expected a revert: $*"
    fi
    if printf '%s' "$err" | grep -qi 'revert'; then
      say "  ok  refused: $2 from $from"
      return 0
    fi
    sleep $((i * 2))
  done
  fail "could not tell whether this reverts ($*): $err"
}
exit_value() { calc "$LOCKED - $LOCKED * ($1 - $2) // $STREAM"; }

CHAIN="$(retry cast chain-id --rpc-url "$RPC")"
case "$CHAIN" in
  11155111)
    [ -z "${TBD_REHEARSAL_OWNER_UNLOCKED:-}" ] || fail "Sepolia requires a keystore"
    [ "$(echo "$OWNER" | tr 'A-F' 'a-f')" = 0xcb43078c32423f5348cab5885911c3b5fae217f9 ] || fail "on Sepolia the owner is ripe0x.eth" ;;
  31337)
    [[ "$RPC" =~ ^http://127\.0\.0\.1:[0-9]+$ ]] || fail "Anvil requires a loopback RPC"
    ;;
  1) echo "this is mainnet. The rehearsal never runs there." >&2; exit 1 ;;
  *) echo "chain $CHAIN is not Sepolia" >&2; exit 1 ;;
esac

if [ -z "$(get CHAIN)" ]; then
  [ ! -s "$STATE" ] || fail "use a new rehearsal directory for this script version"
  put CHAIN "$CHAIN"
fi
eq "$(get CHAIN)" "$CHAIN" "rehearsal chain"
REHEARSAL_GRACE="$(get REHEARSAL_GRACE)"
[ -n "$REHEARSAL_GRACE" ] || REHEARSAL_GRACE="${TBD_REHEARSAL_GRACE:-$LAUNCH_GRACE}"
STREAM="$(get STREAM)"
[ -n "$STREAM" ] || STREAM="${TBD_REHEARSAL_STREAM:-604800}"
[[ "$REHEARSAL_GRACE" =~ ^(0|[1-9][0-9]{0,6})$ ]] && (( REHEARSAL_GRACE <= 2592000 )) || fail "invalid grace"
[[ "$STREAM" =~ ^[1-9][0-9]{0,9}$ ]] && (( STREAM <= 3153600000 )) || fail "invalid stream"
deadline() {
  local natural=$(( $(need T0 finalize) + STREAM )) proposed=$(( $1 + REHEARSAL_GRACE ))
  echo "$((natural < proposed ? natural : proposed))"
}

say ""
say "== $STEP  ($(date -u +%Y-%m-%dT%H:%M:%SZ), chain $CHAIN)"

case "$STEP" in
  wallets)
    once
    seen="$(printf '%s %s' "$OWNER" "$FEE_TO" | tr A-F a-f)"
    i=0
    for w in creator artist payout collector1 collector2; do
      i=$((i+1))
      if [ "$CHAIN" = 31337 ]; then
        address="$(cast rpc eth_accounts --rpc-url "$RPC" | jq -er ".[$i]")"
      else
        address="$(cast wallet address --account "tbd-$w")"
      fi
      address="$(cast to-check-sum-address "$address")"
      lower="$(echo "$address" | tr A-F a-f)"
      [[ " $seen " != *" $lower "* ]] || fail "wallet roles must be distinct"
      seen="$seen $lower"
      put "wallet_$w" "$address"
      put "initial_$w" "$(balance "$address")"
      say "  $w: $address"
    done
    say "  owner: $OWNER"
    say "  fee recipient: $FEE_TO"
    say "Seven different addresses. Test ETH only in the five new ones."
    finish
    ;;

  fund)
    once
    need DONE_factory factory >/dev/null
    CREATOR="$(addr creator)"
    HAVE="$(balance "$OWNER")"
    FUND_TOTAL="$(get FUND_TOTAL)"
    if [ -z "$FUND_TOTAL" ]; then
      GAS_PRICE="$(retry cast gas-price --rpc-url "$RPC")"
      # Keep the existing gas reserve with the owner. The test accounts
      # share at least 0.1 ETH or the cost of sixty million gas.
      FUND_TOTAL="${TBD_REHEARSAL_FUND:-$(calc "max(100000000000000000, $GAS_PRICE * 60000000)")}"
      NEEDED="$(calc "$FUND_TOTAL + max(50000000000000000, $GAS_PRICE * 150000000)")"
      say "  owner balance: $(cast from-wei "$HAVE") ETH, gas price $GAS_PRICE wei"
      [ "$(calc "1 if $HAVE >= $NEEDED else 0")" = 1 ] ||
        fail "the owner needs about $(cast from-wei "$NEEDED") Sepolia ETH: $(cast from-wei "$FUND_TOTAL") for the test wallets plus the owner gas reserve. What is left comes back in the 'sweep' step"
      put FUND_TOTAL "$FUND_TOTAL"
    fi
    send_owner "$CREATOR" --value "$FUND_TOTAL"
    eq "$(gained "$CREATOR")" "$FUND_TOTAL" "the creator has the test ETH"
    SHARE="$(calc "$FUND_TOTAL // 4")"
    for w in artist collector1 collector2; do
      send creator "$(addr "$w")" --value "$SHARE"
      eq "$(gained "$(addr "$w")")" "$SHARE" "$w funded"
    done
    finish
    ;;

  factory)
    once
    # Only the private Anvil harness may deploy. A missing or bad Sepolia
    # record must never turn an attachment into a new deployment.
    if [ "$CHAIN" = 31337 ] && [ "${2:-}" != --existing ] && [ -z "$(get FACTORY)" ]; then
      RESUME=""
      if [ -e "broadcast/DeployTBDFactory.s.sol/$CHAIN/tbd-in-flight.json" ]; then
        [ -e "$DIR/factory.started" ] || fail "unrelated factory deployment needs reconciliation"
        RESUME=--resume
      elif [ -e "$DIR/factory.started" ]; then
        fail "verify prior deployment and restore its record before retrying"
      fi
      touch "$DIR/factory.started"
      say "  the owner signs the factory deploy (three contracts, one at a time)"
      # Exercise the production wrapper on the private node.
      env RPC_URL="$RPC" VERIFY=0 TBD_FACTORY_OWNER="$OWNER" \
        TBD_FEE_RECIPIENT="$FEE_TO" TBD_FEE_BPS=300 TBD_EXIT_GRACE="$LAUNCH_GRACE" \
        bash script/deploy-tbd.sh anvil $RESUME 2>&1 | tee -a "$DIR/factory.log" | grep -E "^(  ok|  gas|  TBD|  note|  explorer|deploy complete|refusing)" | tee -a "$LOG" || {
          rc="${PIPESTATUS[0]}"
          [ "$rc" != 9 ] || exit 9
          fail "factory command failed. Check $DIR/factory.log before recovery"
        }
      grep -q "deploy complete for anvil" "$DIR/factory.log" || fail "the factory deploy did not finish. See $DIR/factory.log"
    fi
    verified="$(env CHAIN_ID="$CHAIN" RPC_URL="$RPC" DEPLOYER="$OWNER" python3 script/tbd-receipts.py existing-factory)"
    read -r IMPL RIMPL FACTORY <<<"$verified"
    if [ -n "$(get FACTORY)" ]; then
      eq "$(get FACTORY)" "$FACTORY" "same factory as the saved rehearsal"
    fi
    # A standalone deployment has no rehearsal log. Recover the measured
    # multiplier from its archived journal, or take an explicit operator value.
    archive="broadcast/DeployTBDFactory.s.sol/$CHAIN/tbd-in-flight-$FACTORY.json"
    GAS_MULT="${GAS_ESTIMATE_MULTIPLIER:-$(get GAS_MULT)}"
    if [ -z "$GAS_MULT" ] && [ -f "$archive" ]; then
      GAS_MULT="$(jq -er '.multiplier' "$archive")"
    fi
    [[ "$GAS_MULT" =~ ^[1-9][0-9]*$ ]] || fail "missing or invalid gas multiplier, supply GAS_ESTIMATE_MULTIPLIER"
    eq "$(call "$FACTORY" 'owner()(address)')" "$(cast to-check-sum-address "$OWNER")" "factory owner"
    eq "$(call "$FACTORY" 'implementation()(address)')" "$IMPL" "factory implementation"
    eq "$(call "$FACTORY" 'rendererImplementation()(address)')" "$RIMPL" "factory renderer implementation"
    eq "$(call "$FACTORY" 'projectCount()(uint256)')" 0 "no projects before the rehearsal"
    eq "$(call "$FACTORY" 'feeRecipient()(address)')" "$FEE_TO" "fee recipient"
    eq "$(call "$FACTORY" 'feeBps()(uint16)')" 300 "fee 3%"
    eq "$(call "$FACTORY" 'exitGrace()(uint64)')" "$LAUNCH_GRACE" "exit grace three days, the launch value"
    eq "$(call "$FACTORY" 'paused()(bool)')" true "creation paused before rehearsal"
    eq "$(call "$FACTORY" 'isProject(address)(bool)' "$IMPL")" false "the implementation is not a project"
    refused "$OWNER" "$IMPL" 'activate(address)' "$OWNER"
    say "  verified factory $FACTORY, gas estimate multiplier $GAS_MULT%"
    put GAS_MULT "$GAS_MULT"
    put IMPL "$IMPL"
    put RIMPL "$RIMPL"
    put FACTORY "$FACTORY"
    finish
    ;;

  grace)
    once
    need DONE_factory factory >/dev/null
    FACTORY="$(need FACTORY factory)"
    [ -n "$(get STREAM)" ] || put STREAM "$STREAM"
    [ -n "$(get REHEARSAL_GRACE)" ] || put REHEARSAL_GRACE "$REHEARSAL_GRACE"
    refused "$(addr creator)" "$FACTORY" 'setExitGrace(uint64)' "$REHEARSAL_GRACE"
    refused "$OWNER" "$FACTORY" 'setExitGrace(uint64)' 2592001
    send_owner "$FACTORY" 'setExitGrace(uint64)' "$REHEARSAL_GRACE"
    eq "$(call "$FACTORY" 'exitGrace()(uint64)')" "$REHEARSAL_GRACE" "exit grace is $REHEARSAL_GRACE seconds for projects created now"
    say "Mainnet launches at three days. The projects below carry $REHEARSAL_GRACE seconds."
    finish
    ;;

  unpause)
    once
    FACTORY="$(need FACTORY factory)"
    need DONE_grace grace >/dev/null
    if [ -z "$REPLAY" ]; then
      eq "$(call "$FACTORY" 'paused()(bool)')" true "creation still paused"
      eq "$(call "$FACTORY" 'projectCount()(uint256)')" 0 "no projects before first opening"
    fi
    refused "$(addr creator)" "$FACTORY" 'setPaused(bool)' false
    send_owner "$FACTORY" 'setPaused(bool)' false
    jq -e --arg factory "$FACTORY" --arg topic "$(cast keccak 'PausedSet(bool)')" \
      --arg data "$(cast abi-encode 'f(bool)' false)" '
        any(.logs[]; (.address | ascii_downcase) == ($factory | ascii_downcase)
            and .topics == [$topic] and .data == $data)' <<<"$RECEIPT" >/dev/null ||
      fail "missing PausedSet(false) from the factory"
    eq "$(call "$FACTORY" 'paused()(bool)')" false "owner opened creation to everyone"
    finish
    ;;

  create)
    once
    FACTORY="$(need FACTORY factory)"
    CREATOR="$(addr creator)"
    ARTIST="$(addr artist)"
    GAS_MULT="${GAS_ESTIMATE_MULTIPLIER:-$(get GAS_MULT)}"
    [[ "$GAS_MULT" =~ ^[1-9][0-9]*$ ]] || fail "missing or invalid project gas multiplier"
    need DONE_unpause unpause >/dev/null
    export TBD_MAX_PER_ADDRESS=0 TBD_WINDOW_START=0 TBD_PUBLIC_ALLOTMENT=0
    wallet_args creator
    create() {
      local mark="$DIR/$4.nonce" run="broadcast/DeployTBD.s.sol/$CHAIN/run-latest.json"
      local tx nonce pending result
      nonce="$(cast nonce "$CREATOR" --rpc-url "$RPC")"
      pending="$(cast nonce "$CREATOR" --block pending --rpc-url "$RPC")"
      eq "$nonce" "$pending" "no pending creator transaction"
      export TBD_FACTORY="$FACTORY" TBD_NAME="$1" TBD_SYMBOL="$2" TBD_ARTIST="$ARTIST"
      export TBD_EARLY_PRICE="$PRICE" TBD_MIN_PUBLIC_PRICE="$FLOOR" TBD_MIN_COPIES="$3" TBD_EARLY_LIMIT=3 TBD_CAP=6
      export TBD_WINDOW_LENGTH="$5" TBD_STREAM_LENGTH="$STREAM" TBD_ADVANCE_BPS=4000 TBD_ROYALTY_BPS=500
      if [ ! -e "$mark" ]; then
        (set -C; echo "$nonce" >"$mark") || fail "project transaction already started"
        forge script script/DeployTBD.s.sol --rpc-url "$RPC" --broadcast --slow "${SIGNER[@]}" \
          --sender "$CREATOR" --gas-estimate-multiplier "$GAS_MULT" >"$DIR/$4.log" 2>&1 || { tail -20 "$DIR/$4.log" >&2; fail "create failed. See $DIR/$4.log"; }
        if [ "$CHAIN" = 31337 ] && [ "${TBD_REHEARSAL_STOP_CREATE:-}" = "$4" ]; then exit 9; fi
      fi
      # A retry may only recover this exact creation, never buy another nonce.
      nonce="$(cat "$mark")"
      eq "$(cast nonce "$CREATOR" --rpc-url "$RPC")" "$((nonce+1))" "one creation mined"
      tx="$(jq -er '.transactions | select(length==1) | .[0].hash' "$run")" || fail "missing creation hash"
      eq "$(cast to-dec "$(cast tx "$tx" nonce --rpc-url "$RPC")")" "$nonce" "creator nonce"
      result="$(env CHAIN_ID="$CHAIN" RPC_URL="$RPC" TBD_CREATOR="$CREATOR" TBD_FACTORY="$FACTORY" \
        TBD_IMPLEMENTATION="$(get IMPL)" TBD_RENDERER_IMPLEMENTATION="$(get RIMPL)" \
        TBD_FEE_RECIPIENT="$FEE_TO" TBD_FEE_BPS=300 TBD_EXIT_GRACE="$REHEARSAL_GRACE" \
        python3 script/tbd-receipts.py project "$tx")"
      put "$4-tx" "$tx"
      put "$6" "${result##* }"
      put "$7" "${result%% *}"
    }
    if [ -z "$(get TOKEN)" ]; then create "TBD Rehearsal" TBDR 2 create-a "$WINDOW" RENDERER TOKEN; fi
    if [ -z "$(get TOKEN_B)" ]; then create "TBD Rehearsal Short" TBDS 3 create-b "$SHORT_WINDOW" RENDERER_B TOKEN_B; fi
    TOKEN="$(get TOKEN)"
    RENDERER="$(get RENDERER)"
    TOKEN_B="$(get TOKEN_B)"
    say "  project to fund: $TOKEN"
    say "  project to fail: $TOKEN_B"
    for p in "$TOKEN" "$TOKEN_B"; do
      eq "$(call "$FACTORY" 'isProject(address)(bool)' "$p")" true "the factory knows $p"
      eq "$(call "$p" 'artist()(address)')" "$ARTIST" "artist"
      first_time eq "$(call "$p" 'payout()(address)')" "$ARTIST" "payout is the artist until the artist names one"
      eq "$(call "$p" 'feeBps()(uint16)')" 300 "fee from the factory"
      eq "$(call "$p" 'exitGrace()(uint64)')" "$REHEARSAL_GRACE" "exit grace from the factory"
      first_time eq "$(call "$p" 'state()(uint8)')" 0 "inactive"
    done
    eq "$(call "$TOKEN" 'lockedPerToken()(uint256)')" "$LOCKED" "locked per copy"
    first_time refused "$(addr collector1)" "$TOKEN" 'mint(uint256)' 1 --value "$PRICE"
    refused "$CREATOR" "$TOKEN" 'activate(address)' "$CREATOR"
    refused "$CREATOR" "$TOKEN" 'setPayout(address)' "$CREATOR"
    refused "$OWNER" "$TOKEN" 'activate(address)' "$OWNER"
    finish
    ;;

  activate)
    once
    TOKEN="$(need TOKEN create)"
    TOKEN_B="$(need TOKEN_B create)"
    PAYOUT="$(addr payout)"
    for pair in "$TOKEN:$WINDOW" "$TOKEN_B:$SHORT_WINDOW"; do
      p="${pair%%:*}"
      send artist "$p" 'activate(address)' "$PAYOUT"
      eq "$(call "$p" 'payout()(address)')" "$PAYOUT" "the artist named the payout"
      eq "$(call "$p" 'state()(uint8)')" 2 "open"
      eq "$(($(call "$p" 'windowEnd()(uint64)') - $(call "$p" 'windowStart()(uint64)')))" "${pair##*:}" "a full window from activation"
    done
    refused "$(addr artist)" "$TOKEN" 'activate(address)' "$PAYOUT"
    say "The short project's window closes at $(utc "$(call "$TOKEN_B" 'windowEnd()(uint64)')"). The 'failed' step, near the end, needs that to have passed."
    finish
    ;;

  mint)
    once
    TOKEN="$(need TOKEN create)"
    TOKEN_B="$(need TOKEN_B create)"
    C1="$(addr collector1)"
    C2="$(addr collector2)"
    refused "$C1" "$TOKEN" 'mint(uint256)' 1 --value 1
    send collector1 "$TOKEN" 'mint(uint256)' 1 --value "$PRICE"
    send collector2 "$TOKEN" 'mintTo(uint256,address)' 1 "$C1" --value "$PRICE"
    send collector2 "$TOKEN" 'mint(uint256)' 1 --value "$PRICE"
    eq "$(call "$TOKEN" 'ownerOf(uint256)(address)' 2)" "$C1" "copy 2 went to the recipient"
    eq "$(call "$TOKEN" 'mintedBy(address)(uint256)' "$C1")" 2 "counted against the recipient"
    eq "$(call "$TOKEN" 'mintedBy(address)(uint256)' "$C2")" 1 "not against the payer"
    eq "$(call "$TOKEN" 'held()(uint256)')" "$((3 * PRICE))" "held after three mints"
    eq "$(call "$TOKEN" 'state()(uint8)')" 3 "sold out: the early mint is closed before its window ends"
    refused "$C2" "$TOKEN" 'mint(uint256)' 1 --value "$PRICE"
    refused "$C1" "$TOKEN" 'burn(uint256)' 1
    send collector1 "$TOKEN_B" 'mint(uint256)' 1 --value "$PRICE"
    eq "$(call "$TOKEN_B" 'held()(uint256)')" "$PRICE" "one copy of three needed in the short project"
    refused "$C1" "$TOKEN_B" 'finalize()'
    say "The first project sold out, so 'finalize' can run now."
    finish
    ;;

  finalize)
    once
    TOKEN="$(need TOKEN create)"
    PAYOUT="$(addr payout)"
    send collector2 "$TOKEN" 'finalize()'
    T0="$TS"
    [ -n "$(get T0)" ] || put T0 "$T0"
    [ "$T0" -le "$(call "$TOKEN" 'windowEnd()(uint64)')" ] || fail "this ran after the window closed, so it did not prove the sold out path"
    say "  ok  settled before the window closed, because the early copies sold out"
    eq "$(call "$TOKEN" 'state()(uint8)')" 5 "streaming"
    eq "$(call "$TOKEN" 'streamStart()(uint64)')" "$T0" "stream start"
    eq "$(call "$TOKEN" 'streamEnd()(uint64)')" "$((T0 + STREAM))" "natural stream end"
    eq "$(call "$TOKEN" 'feeOwed()(uint256)')" "$((3 * FEE))" "fee booked on three copies"
    eq "$(call "$TOKEN" 'held()(uint256)')" "$((3 * (PRICE - FEE)))" "held after the fee"
    send collector2 "$TOKEN" 'claim()'
    eq "$(gained "$PAYOUT")" "$(calc "3 * ($PRICE - $FEE) - 3 * $(exit_value "$TS" "$T0")")" "claim paid the advance and the seconds streamed, to the payout"
    finish
    ;;

  stream)
    once
    TOKEN="$(need TOKEN create)"
    RENDERER="$(need RENDERER create)"
    T0="$(need T0 finalize)"
    C1="$(addr collector1)"
    C2="$(addr collector2)"
    first_time refused "$C2" "$TOKEN" 'exit(uint256)' 1
    send collector1 "$TOKEN" 'exit(uint256)' 1
    eq "$(calc "$(gained "$C1") + $GAS_COST")" "$(exit_value "$TS" "$T0")" "exit paid exactly the unstreamed part"
    eq "$(call "$TOKEN" 'openSpots()(uint256)')" 1 "the spot is open again"
    send collector2 "$TOKEN" 'remint()' --value "$PRICE"
    eq "$(call "$TOKEN" 'ownerOf(uint256)(address)' 4)" "$C2" "remint is a new id, 4"
    eq "$(call "$TOKEN" 'supportsInterface(bytes4)(bool)' 0x88495fe7)" true "the value interface is advertised"
    send collector1 "$TOKEN" 'burn(uint256)' 2
    eq "$(calc "$(gained "$C1") + $GAS_COST")" "$(exit_value "$TS" "$T0")" "burn paid exactly valueOf"
    refused "$C1" "$RENDERER" 'setArtwork(string,string)' 'ipfs://not-yours' ''
    send artist "$TOKEN" 'note(string,string)' 'rehearsal note' ''
    eq "$(call "$TOKEN" 'noteCount()(uint64)')" 1 "one note"
    send artist "$RENDERER" 'setArtwork(string,string)' 'ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi' ''
    retry cast call "$TOKEN" 'tokenURI(uint256)(string)' 3 --block "$BLOCK" --rpc-url "$RPC" | grep -q '^"data:application/json' || fail "tokenURI is not a data URI"
    say "  ok  tokenURI answers for copy 3"
    eq "$(call "$TOKEN" 'liveEarly()(uint256)')" 2 "two early copies live: 3 and 4"
    finish
    ;;

  complete)
    once
    TOKEN="$(need TOKEN create)"
    refused "$(addr collector2)" "$TOKEN" 'complete()'
    refused "$(addr creator)" "$TOKEN" 'complete()'
    first_time eq "$(call "$TOKEN" 'completedAt()(uint64)')" 0 "not complete yet"
    first_time [ "$(call "$TOKEN" 'exitValue()(uint256)')" != 0 ] || fail "exits were already closed before complete"
    send artist "$TOKEN" 'complete()'
    [ -n "$(get COMPLETED)" ] || put COMPLETED "$TS"
    eq "$(call "$TOKEN" 'completedAt()(uint64)')" "$TS" "completed at the call"
    END="$(deadline "$TS")"
    eq "$(call "$TOKEN" 'streamEnd()(uint64)')" "$END" "earlier of natural end and grace"
    say "Remaining seconds: $((END - TS))"
    refused "$(addr artist)" "$TOKEN" 'complete()'
    if [ "$REHEARSAL_GRACE" = 0 ]; then
      eq "$(call "$TOKEN" 'state()(uint8)')" 6 "ended in the same block"
      eq "$(call "$TOKEN" 'exitValue()(uint256)')" 0 "exits closed in the same block"
      say "Run 'after' now."
    else
      eq "$(call "$TOKEN" 'state()(uint8)')" 5 "still streaming through the grace"
      [ "$(call "$TOKEN" 'exitValue()(uint256)')" != 0 ] || fail "exit value dropped to zero at complete"
      say "  ok  exits are still open"
      send collector2 "$TOKEN" 'exit(uint256)' 4
      [ "$TS" -lt "$END" ] || fail "late exit"
      eq "$(calc "$(gained "$(addr collector2)") + $GAS_COST")" "$(exit_value "$TS" "$(need T0 finalize)")" "paid exit during grace"
      say "Exits close at $(utc "$END"). Run 'after' any time past that."
    fi
    finish
    ;;

  after)
    once
    TOKEN="$(need TOKEN create)"
    RENDERER="$(need RENDERER create)"
    COMPLETED="$(need COMPLETED complete)"
    C1="$(addr collector1)"
    C2="$(addr collector2)"
    PAYOUT="$(addr payout)"
    END="$(deadline "$COMPLETED")"
    eq "$(call "$TOKEN" 'streamEnd()(uint64)')" "$END" "the end has not moved"
    NOW="$(now)"
    if [ -z "$REPLAY" ] && [ "$NOW" -lt "$END" ]; then
      say "Exits are open for another $((END - NOW)) seconds, until $(utc "$END"). Nothing sent. Run this step again then."
      exit 0
    fi
    eq "$(call "$TOKEN" 'state()(uint8)')" 6 "ended"
    eq "$(call "$TOKEN" 'exitValue()(uint256)')" 0 "exit value is zero"
    first_time eq "$(call "$TOKEN" 'valueOf(uint256)(uint256)' 3)" 0 "a copy is worth nothing now"
    first_time refused "$C2" "$TOKEN" 'exit(uint256)' 3
    refused "$C1" "$TOKEN" 'remint()' --value "$PRICE"
    send collector2 "$TOKEN" 'claim()'
    HELD="$(retry cast call "$TOKEN" 'held()(uint256)' --block "$((BLOCK - 1))" --rpc-url "$RPC" | cut -d ' ' -f 1)"
    eq "$(gained "$PAYOUT")" "$HELD" "the artist's payout got everything left in escrow"
    eq "$(call "$TOKEN" 'held()(uint256)')" 0 "escrow empty"
    eq "$(call "$TOKEN" 'feeOwed()(uint256)')" "$((4 * FEE))" "fee owed: three early copies and one remint"
    send collector2 "$TOKEN" 'claimFee()'
    eq "$(gained "$FEE_TO")" "$((4 * FEE))" "the fee reached the fee recipient"

    refused "$C1" "$TOKEN" 'openPublic(uint256)' "$FLOOR"
    first_time refused "$(addr artist)" "$TOKEN" 'openPublic(uint256)' "$((FLOOR - 1))"
    send artist "$TOKEN" 'openPublic(uint256)' "$FLOOR"
    send collector2 "$TOKEN" 'mintPublic(uint256)' 1 --value "$FLOOR"
    send artist "$TOKEN" 'setPublicPrice(uint256)' "$PUBLIC_PRICE"
    refused "$C1" "$TOKEN" 'mintPublic(uint256)' 1 --value "$FLOOR"
    send collector1 "$TOKEN" 'mintPublicTo(uint256,address)' 1 "$C2" --value "$PUBLIC_PRICE"
    eq "$(call "$TOKEN" 'livePublic()(uint256)')" 2 "two public copies"
    eq "$(call "$TOKEN" 'ownerOf(uint256)(address)' 6)" "$C2" "the second public copy went to the recipient"
    eq "$(call "$TOKEN" 'royaltyInfo(uint256,uint256)(address,uint256)' 3 10000 | head -1)" "$PAYOUT" "royalty goes to the payout"
    send collector2 "$TOKEN" 'burn(uint256)' 3
    eq "$(calc "$(gained "$C2") + $GAS_COST")" 0 "burning after the end moves no ETH"
    eq "$(call "$TOKEN" 'totalSupply()(uint256)')" "$((REHEARSAL_GRACE == 0 ? 3 : 2))" "live copies after exits and burns"

    send collector2 "$TOKEN" 'claim()'
    eq "$(gained "$PAYOUT")" "$(calc "$FLOOR + $PUBLIC_PRICE - ($FLOOR + $PUBLIC_PRICE) * 300 // 10000")" "public proceeds less the fee"
    send collector2 "$TOKEN" 'claimFee()'
    eq "$(balance "$TOKEN" "$BLOCK")" 0 "nothing stranded in the project"

    send artist "$RENDERER" 'lockArtwork()'
    refused "$(addr artist)" "$RENDERER" 'setArtwork(string,string)' 'ipfs://other' ''
    send artist "$TOKEN" 'freezeRenderer()'
    refused "$(addr artist)" "$TOKEN" 'setRenderer(address)' "$C1"
    eq "$(call "$TOKEN" 'rendererFrozen()(bool)')" true "renderer frozen"
    finish
    ;;

  settings)
    once
    FACTORY="$(need FACTORY factory)"
    TOKEN="$(need TOKEN create)"
    send_owner "$FACTORY" 'setExitGrace(uint64)' "$LAUNCH_GRACE"
    eq "$(call "$FACTORY" 'exitGrace()(uint64)')" "$LAUNCH_GRACE" "the factory is back at three days"
    eq "$(call "$TOKEN" 'exitGrace()(uint64)')" "$REHEARSAL_GRACE" "the project that exists kept its own grace"
    refused "$(addr creator)" "$FACTORY" 'setPaused(bool)' true
    send_owner "$FACTORY" 'setPaused(bool)' true
    eq "$(call "$FACTORY" 'paused()(bool)')" true "creation paused at the settings receipt"
    # A replay reads the original receipt block. Check the live state too.
    eq "$(retry cast call "$FACTORY" 'paused()(bool)' --rpc-url "$RPC")" true "creation remains paused"
    # Other creators can use the factory once it opens. Check the two
    # rehearsal projects by address, independent of other callers.
    eq "$(call "$FACTORY" 'isProject(address)(bool)' "$TOKEN")" true "funded project still registered"
    eq "$(call "$FACTORY" 'isProject(address)(bool)' "$(need TOKEN_B create)")" true "second project still registered"
    if [ "$CHAIN" = 31337 ]; then
      eq "$(call "$FACTORY" 'projectCount()(uint256)')" 2 "two projects on the private node"
    fi
    finish
    ;;

  failed)
    once
    TOKEN_B="$(need TOKEN_B create)"
    C1="$(addr collector1)"
    END="$(call "$TOKEN_B" 'windowEnd()(uint64)')"
    NOW="$(now)"
    if [ -z "$REPLAY" ] && [ "$NOW" -le "$END" ]; then
      say "The short project's window is open for another $((END - NOW + 1)) seconds, until $(utc "$END"). Nothing sent. Run this step again then."
      exit 0
    fi
    send collector2 "$TOKEN_B" 'finalize()'
    eq "$(call "$TOKEN_B" 'state()(uint8)')" 4 "the short project failed: one copy of the three it needed"
    eq "$(call "$TOKEN_B" 'valueOf(uint256)(uint256)' 1)" "$PRICE" "its copy is worth the full price"
    eq "$(call "$TOKEN_B" 'feeOwed()(uint256)')" 0 "no fee on a failed raise"
    refused "$(addr artist)" "$TOKEN_B" 'complete()'
    refused "$(addr collector2)" "$TOKEN_B" 'claim()'
    send collector1 "$TOKEN_B" 'burn(uint256)' 1
    eq "$(calc "$(gained "$C1") + $GAS_COST")" "$PRICE" "the refund is the full price, through burn"
    eq "$(balance "$TOKEN_B" "$BLOCK")" 0 "nothing left in the failed project"
    finish
    ;;

  sweep)
    once
    need DONE_failed failed >/dev/null
    need DONE_after after >/dev/null
    need DONE_settings settings >/dev/null
    FACTORY="$(need FACTORY factory)"
    eq "$(call "$FACTORY" 'paused()(bool)')" true "creation paused before sweep"
    for w in creator artist payout collector1 collector2; do
      # Reserve the starting balance and a gas allowance. Reuse the same
      # amounts and receipt indexes on restart even if gas prices changed.
      amount="$(get "sweep_$w")"
      if [ -z "$amount" ]; then
        HAVE="$(balance "$(addr "$w")")"
        KEEP="$(calc "$(need "initial_$w" wallets) + $(retry cast gas-price --rpc-url "$RPC") * 21000 * 3")"
        amount="$(calc "max(0, $HAVE - $KEEP)")"
        put "sweep_$w" "$amount"
      fi
      if [ "$amount" != 0 ]; then
        send "$w" "$OWNER" --value "$amount"
        say "  $w sent back $(cast from-wei "$amount") ETH"
      else
        say "  $w has nothing worth sending back"
      fi
    done
    eq "$(retry cast call "$FACTORY" 'paused()(bool)' --rpc-url "$RPC")" true "rehearsal finished with creation paused"
    finish
    ;;

  status)
    for k in FACTORY IMPL RIMPL TOKEN RENDERER TOKEN_B; do say "  $k: $(get "$k")"; done
    grep -E '^DONE_' "$STATE" | sed 's/^DONE_/  done: /' | tee -a "$LOG" || {
          rc="${PIPESTATUS[0]}"
          [ "$rc" != 9 ] || exit 9
          fail "factory command failed. Check $DIR/factory.log before recovery"
        }
    TOKEN="$(get TOKEN)"
    if [ -n "$TOKEN" ]; then
      say "  project state: $(call "$TOKEN" 'state()(uint8)') (0 inactive, 2 open, 3 closed, 4 failed, 5 streaming, 6 ended)"
      say "  exit value now: $(call "$TOKEN" 'exitValue()(uint256)') wei"
      SE="$(call "$TOKEN" 'streamEnd()(uint64)')"
      [ "$SE" = 0 ] || say "  exits end: $(utc "$SE")"
    fi
    say "  log: $LOG"
    ;;

  *)
    sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
