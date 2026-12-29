#!/usr/bin/env bash
# TBD rehearsal on Sepolia, one step at a time, through the real deploy
# scripts with real signatures. Every step checks what it did against chain
# state and stops on the first difference.
#
#   bash script/tbd-sepolia-rehearsal.sh <step>
#
# Steps, in order. One sitting, about fifteen minutes, with no waiting:
#   wallets    make throwaway Sepolia keystores for creator, artist, payout and two collectors
#   fund       the owner sends test ETH to the creator, who passes it on
#   factory    deploy the factory through script/deploy-tbd.sh with the mainnet settings
#   grace      the owner sets the exit grace for the projects below
#   create     the creator creates two projects for the artist: one to fund, one to fail
#   activate   the artist activates both and names the payout
#   mint       early copies, one of them bought for someone else
#   finalize   the early copies sold out, so the raise settles at once and streams
#   stream     an exit, a remint, a paid burn, a note, an artwork
#   complete   the artist marks the work done
#   after      exits are closed, the artist claims the rest, public sale, locks
#   settings   the owner puts the grace back to three days and tries the pause
#   failed     the second project missed its minimum: full refund
#   sweep      the throwaway wallets send what is left back to the owner
# Any time:
#   status     where things stand
#
# The exit grace is zero here, so `complete` closes exits in its own block
# and nothing has to be waited for. Mainnet launches at three days. To see
# a real grace run out on Sepolia, set TBD_REHEARSAL_GRACE to its length in
# seconds before the `grace` step: `after` then waits for it.
#
# The owner signs with the `ripe0x` keystore and is asked for its password
# each time. The throwaway wallets hold test ETH only. Their keystores sit
# in ~/.tbd-sepolia-rehearsal under a fixed password, which is why they must
# never hold anything of value.
#
# This script refuses mainnet. Nothing here deploys to mainnet.
set -euo pipefail

cd "$(dirname "$0")/.."
for tool in cast forge jq python3; do
  command -v "$tool" >/dev/null || { echo "missing $tool" >&2; exit 1; }
done

STEP="${1:-}"
RPC="${TBD_REHEARSAL_RPC:-https://sepolia.gateway.tenderly.co}"
DIR="${TBD_REHEARSAL_DIR:-$HOME/.tbd-sepolia-rehearsal}"
STATE="$DIR/state"
LOG="$DIR/log.txt"
PW=tbd-rehearsal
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
# The project that funds sells out, so its window never has to run out. A
# day leaves room to finish the early steps. The one that fails gets five minutes.
WINDOW=86400
SHORT_WINDOW=300
STREAM=259200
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
addr() { cast wallet address --keystore "$DIR/$1" --password "$PW"; }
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
  local label="$1" file
  shift
  N=$((N + 1))
  file="$DIR/tx/$STEP-$N.json"
  if [ -s "$file" ]; then
    RECEIPT="$(cat "$file")"
    say "  already sent, checking again: $label"
  else
    RECEIPT="$(cast send "$@" --rpc-url "$RPC" --json)"
    [ "$(printf '%s\n' "$RECEIPT" | jq -r '.status')" = 0x1 ] || fail "the transaction reverted: $label"
    printf '%s\n' "$RECEIPT" >"$file"
    # Test hook: stop as if the connection dropped right after this transaction.
    if [ "${TBD_REHEARSAL_STOP_AFTER:-0}" = "$N" ]; then say "stopped after transaction $N (test hook)"; exit 9; fi
  fi
  settle "$label"
}
# send <wallet> <to> <signature> [args...]
send() {
  local who="$1"
  shift
  deliver "$who: $*" "$@" --keystore "$DIR/$who" --password "$PW"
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
logged() { grep -E "^ *$2: 0x" "$1" | tail -1 | grep -oE '0x[0-9a-fA-F]{40}'; }
exit_value() { calc "$LOCKED - $LOCKED * ($1 - $2) // $STREAM"; }

CHAIN="$(retry cast chain-id --rpc-url "$RPC")"
ENV_NAME=sepolia
case "$CHAIN" in
  11155111) [ "$(echo "$OWNER" | tr 'A-F' 'a-f')" = 0xcb43078c32423f5348cab5885911c3b5fae217f9 ] || fail "on Sepolia the owner is ripe0x.eth" ;;
  31337) ENV_NAME=anvil ;;
  1) echo "this is mainnet. The rehearsal never runs there." >&2; exit 1 ;;
  *) echo "chain $CHAIN is not Sepolia" >&2; exit 1 ;;
esac

# The grace the rehearsal projects carry. Chosen once, in the `grace` step.
REHEARSAL_GRACE="$(get REHEARSAL_GRACE)"
[ -n "$REHEARSAL_GRACE" ] || REHEARSAL_GRACE="${TBD_REHEARSAL_GRACE:-0}"

say ""
say "== $STEP  ($(date -u +%Y-%m-%dT%H:%M:%SZ), chain $CHAIN)"

case "$STEP" in
  wallets)
    for w in creator artist payout collector1 collector2; do
      [ -f "$DIR/$w" ] || cast wallet new "$DIR" "$w" --unsafe-password "$PW" >/dev/null 2>&1
      say "  $w: $(addr "$w")"
    done
    say "  owner: $OWNER"
    say "  fee recipient: $FEE_TO"
    say "Seven different addresses. Test ETH only in the five new ones."
    finish
    ;;

  fund)
    once
    CREATOR="$(addr creator)"
    HAVE="$(balance "$OWNER")"
    FUND_TOTAL="$(get FUND_TOTAL)"
    if [ -z "$FUND_TOTAL" ]; then
      GAS_PRICE="$(retry cast gas-price --rpc-url "$RPC")"
      # Sepolia charges about 1,530 gas per byte of new contract code since
      # Glamsterdam, so the factory deploy is near fifty million gas and
      # every write of new state costs more than on mainnet today. The
      # throwaway wallets get enough for sixty million gas at today's price,
      # never under 0.1 ETH. The owner keeps enough for the deploy with its
      # gas limits, which sit above what is spent.
      FUND_TOTAL="${TBD_REHEARSAL_FUND:-$(calc "max(100000000000000000, $GAS_PRICE * 60000000)")}"
      NEEDED="$(calc "$FUND_TOTAL + max(50000000000000000, $GAS_PRICE * 150000000)")"
      say "  owner balance: $(cast from-wei "$HAVE") ETH, gas price $GAS_PRICE wei"
      [ "$(calc "1 if $HAVE >= $NEEDED else 0")" = 1 ] ||
        fail "the owner needs about $(cast from-wei "$NEEDED") Sepolia ETH: $(cast from-wei "$FUND_TOTAL") for the throwaway wallets plus the factory deploy. What is left comes back in the 'sweep' step"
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
    [ -n "$(get FACTORY)" ] || {
      say "  the owner signs the factory deploy (three contracts, one at a time)"
      # The same script and settings mainnet will use. It writes the record
      # (deployments.$ENV_NAME.json) from on-chain receipts.
      VERIFY_NOW=0
      if [ "$ENV_NAME" = sepolia ] && [ -n "${ETHERSCAN_API_KEY:-}" ]; then VERIFY_NOW=1; fi
      env RPC_URL="$RPC" VERIFY="$VERIFY_NOW" DEPLOYER_ACCOUNT=ripe0x TBD_FACTORY_OWNER="$OWNER" \
        bash script/deploy-tbd.sh "$ENV_NAME" 2>&1 | tee "$DIR/factory.log" | grep -E "^(  ok|  gas|  TBD|  note|  explorer|deploy complete|refusing)" | tee -a "$LOG" || true
      grep -q "deploy complete for $ENV_NAME" "$DIR/factory.log" || fail "the factory deploy did not finish. See $DIR/factory.log"
      # The same gas scaling goes to the project creations below.
      put GAS_MULT "$(grep -oE 'gas estimate multiplier [0-9]+' "$DIR/factory.log" | tail -1 | grep -oE '[0-9]+$' || echo 130)"
      put IMPL "$(jq -r .tbdImplementation "deployments.$ENV_NAME.json")"
      put RIMPL "$(jq -r .tbdRendererImplementation "deployments.$ENV_NAME.json")"
      put FACTORY "$(jq -r .tbdFactory "deployments.$ENV_NAME.json")"
      [ "$VERIFY_NOW" = 1 ] || say "  source not verified: set ETHERSCAN_API_KEY before this step, or use the verify commands in docs/pnd-tbd.md"
    }
    FACTORY="$(get FACTORY)"
    IMPL="$(get IMPL)"
    eq "$(call "$FACTORY" 'owner()(address)')" "$(cast to-check-sum-address "$OWNER")" "factory owner"
    eq "$(call "$FACTORY" 'implementation()(address)')" "$IMPL" "factory implementation"
    eq "$(call "$FACTORY" 'feeRecipient()(address)')" "$FEE_TO" "fee recipient"
    eq "$(call "$FACTORY" 'feeBps()(uint16)')" 300 "fee 3%"
    first_time eq "$(call "$FACTORY" 'exitGrace()(uint64)')" "$LAUNCH_GRACE" "exit grace three days, the launch value"
    eq "$(call "$FACTORY" 'paused()(bool)')" false "not paused"
    eq "$(call "$FACTORY" 'isProject(address)(bool)' "$IMPL")" false "the implementation is not a project"
    refused "$OWNER" "$IMPL" 'activate(address)' "$OWNER"
    finish
    ;;

  grace)
    once
    FACTORY="$(need FACTORY factory)"
    [ -n "$(get REHEARSAL_GRACE)" ] || put REHEARSAL_GRACE "$REHEARSAL_GRACE"
    refused "$(addr creator)" "$FACTORY" 'setExitGrace(uint64)' "$REHEARSAL_GRACE"
    refused "$OWNER" "$FACTORY" 'setExitGrace(uint64)' 2592001
    send_owner "$FACTORY" 'setExitGrace(uint64)' "$REHEARSAL_GRACE"
    eq "$(call "$FACTORY" 'exitGrace()(uint64)')" "$REHEARSAL_GRACE" "exit grace is $REHEARSAL_GRACE seconds for projects created now"
    say "Mainnet launches at three days. The projects below carry $REHEARSAL_GRACE seconds."
    finish
    ;;

  create)
    once
    FACTORY="$(need FACTORY factory)"
    CREATOR="$(addr creator)"
    ARTIST="$(addr artist)"
    GAS_MULT="${GAS_ESTIMATE_MULTIPLIER:-$(get GAS_MULT)}"
    [ -n "$GAS_MULT" ] || GAS_MULT=130
    create() {
      env TBD_FACTORY="$FACTORY" TBD_NAME="$1" TBD_SYMBOL="$2" TBD_ARTIST="$ARTIST" \
        TBD_EARLY_PRICE="$PRICE" TBD_MIN_PUBLIC_PRICE="$FLOOR" TBD_MIN_COPIES="$3" TBD_EARLY_LIMIT=3 TBD_CAP=6 \
        TBD_WINDOW_LENGTH="$5" TBD_STREAM_LENGTH="$STREAM" TBD_ADVANCE_BPS=4000 TBD_ROYALTY_BPS=500 \
        forge script script/DeployTBD.s.sol --rpc-url "$RPC" --broadcast --slow --keystore "$DIR/creator" --password "$PW" \
        --sender "$CREATOR" --gas-estimate-multiplier "$GAS_MULT" >"$DIR/$4.log" 2>&1 || { tail -20 "$DIR/$4.log" >&2; fail "create failed. See $DIR/$4.log"; }
      grep -q 'terms verified against chain state' "$DIR/$4.log" || fail "the project script did not verify its terms"
    }
    if [ -z "$(get TOKEN)" ]; then
      create "TBD Rehearsal" TBDR 2 create-a "$WINDOW"
      put TOKEN "$(cast to-check-sum-address "$(logged "$DIR/create-a.log" 'TBD')")"
      put RENDERER "$(cast to-check-sum-address "$(logged "$DIR/create-a.log" 'TBDRenderer')")"
    fi
    if [ -z "$(get TOKEN_B)" ]; then
      create "TBD Rehearsal Short" TBDS 3 create-b "$SHORT_WINDOW"
      put TOKEN_B "$(cast to-check-sum-address "$(logged "$DIR/create-b.log" 'TBD')")"
    fi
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
    eq "$(call "$TOKEN" 'streamEnd()(uint64)')" "$((T0 + STREAM))" "stream end, three days on"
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
    eq "$(call "$TOKEN" 'streamEnd()(uint64)')" "$((TS + REHEARSAL_GRACE))" "exits end $REHEARSAL_GRACE seconds after the call, days before the stream would have"
    refused "$(addr artist)" "$TOKEN" 'complete()'
    if [ "$REHEARSAL_GRACE" = 0 ]; then
      eq "$(call "$TOKEN" 'state()(uint8)')" 6 "ended in the same block"
      eq "$(call "$TOKEN" 'exitValue()(uint256)')" 0 "exits closed in the same block"
      say "Run 'after' now."
    else
      eq "$(call "$TOKEN" 'state()(uint8)')" 5 "still streaming through the grace"
      [ "$(call "$TOKEN" 'exitValue()(uint256)')" != 0 ] || fail "exit value dropped to zero at complete"
      say "  ok  exits are still open"
      say "Exits close at $(utc "$((TS + REHEARSAL_GRACE))"). Run 'after' any time past that."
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
    END="$((COMPLETED + REHEARSAL_GRACE))"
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
    eq "$(call "$TOKEN" 'totalSupply()(uint256)')" 3 "three copies live: 4, 5 and 6"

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
    eq "$(call "$FACTORY" 'paused()(bool)')" true "paused"
    send_owner "$FACTORY" 'setPaused(bool)' false
    eq "$(call "$FACTORY" 'paused()(bool)')" false "resumed"
    eq "$(call "$FACTORY" 'projectCount()(uint256)')" 2 "two projects, both untouched"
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
    for w in creator artist payout collector1 collector2; do
      HAVE="$(balance "$(addr "$w")")"
      KEEP="$(calc "$(retry cast gas-price --rpc-url "$RPC") * 21000 * 3")"
      if [ "$(calc "1 if $HAVE > $KEEP else 0")" = 1 ]; then
        cast send "$OWNER" --value "$(calc "$HAVE - $KEEP")" --keystore "$DIR/$w" --password "$PW" --rpc-url "$RPC" >/dev/null
        say "  $w sent back $(cast from-wei "$(calc "$HAVE - $KEEP")") ETH"
      else
        say "  $w has nothing worth sending back"
      fi
    done
    finish
    ;;

  status)
    for k in FACTORY IMPL RIMPL TOKEN RENDERER TOKEN_B; do say "  $k: $(get "$k")"; done
    grep -E '^DONE_' "$STATE" | sed 's/^DONE_/  done: /' | tee -a "$LOG" || true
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
