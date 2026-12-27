#!/usr/bin/env bash
# Premint lifecycle against a local Anvil node, through the real deploy
# script and real transactions. Never points at a public RPC and uses
# Anvil's unlocked accounts, so no key enters argv.
#
#   bash script/test/e2e-premint-anvil.sh
set -euo pipefail

cd "$(dirname "$0")/../.."
for tool in anvil cast forge jq python3; do
  command -v "$tool" >/dev/null || { echo "missing $tool" >&2; exit 1; }
done

PORT="${ANVIL_PORT:-18547}"
RPC="http://127.0.0.1:$PORT"
ARTIST=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
C1=0x70997970C51812dc3A010C7d01b50e0d17dc79C8
C2=0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC
C3=0x90F79bf6EB2c4f870365E785982E1f101E93b906
PAYOUT=0x000000000000000000000000000000000000bEEF
FEE_TO=0x000000000000000000000000000000000000FEE5
LATE=0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc
BUYER=0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65
PRICE=50000000000000000
PUBLIC_PRICE=120000000000000000
TMP="$(mktemp -d)"
ANVIL_PID=""
cleanup() {
  if [ -n "$ANVIL_PID" ]; then kill "$ANVIL_PID" 2>/dev/null || true; fi
  rm -rf "$TMP" broadcast/DeployPremint.s.sol/31337
}
trap cleanup EXIT
fail() { echo "e2e-premint: $*" >&2; exit 1; }
eq() { [ "$1" = "$2" ] || fail "$3: got $1, expected $2"; }
call() { cast call "$1" "$2" "${@:3}" --rpc-url "$RPC" | cut -d ' ' -f 1; }
balance() { cast balance "$1" --rpc-url "$RPC"; }
send_as() {
  local from="$1" receipt
  shift
  receipt="$(cast send "$@" --unlocked --from "$from" --rpc-url "$RPC" --json)"
  eq "$(printf '%s\n' "$receipt" | jq -r '.status')" 0x1 "transaction status ($*)"
}
reverts_as() {
  local from="$1"
  shift
  if cast send "$@" --unlocked --from "$from" --rpc-url "$RPC" --json >/dev/null 2>&1; then
    fail "expected a revert: $*"
  fi
}
# Pin the timestamp of the next block, so stream math is exact. Every
# time sensitive transaction below is pinned: node versions differ on what
# timestamp an unpinned block gets.
at() { cast rpc anvil_setNextBlockTimestamp "$1" --rpc-url "$RPC" >/dev/null; }
# Mine an empty block at a timestamp, so later calls and gas estimates see it.
warp_to() { at "$1"; cast rpc evm_mine --rpc-url "$RPC" >/dev/null; }
# What one early copy exits for after `$1` seconds of the ten day stream.
exit_value() { python3 -c "L=28500000000000000; print(L - L*$1//864000)"; }

if cast chain-id --rpc-url "$RPC" >/dev/null 2>&1; then fail "port $PORT already has an RPC server"; fi
anvil --host 127.0.0.1 --port "$PORT" --chain-id 31337 --silent >"$TMP/anvil.log" 2>&1 &
ANVIL_PID=$!
for _ in $(seq 1 40); do
  kill -0 "$ANVIL_PID" 2>/dev/null || fail 'Anvil exited before becoming ready'
  if [ "$(cast chain-id --rpc-url "$RPC" 2>/dev/null || true)" = 31337 ]; then break; fi
  sleep 0.25
done
eq "$(cast chain-id --rpc-url "$RPC")" 31337 "Anvil chain"

# Deploy through the real script: 5 early of cap 8, minimum 3, one hour
# window, ten day stream, one hour notice, advance 40%, fee 3%.
PREMINT_NAME="Future Work" PREMINT_SYMBOL=FUTURE PREMINT_ARTIST="$ARTIST" PREMINT_PAYOUT="$PAYOUT" \
PREMINT_FEE_RECIPIENT="$FEE_TO" PREMINT_FEE_BPS=300 PREMINT_EARLY_PRICE="$PRICE" \
PREMINT_MIN_PUBLIC_PRICE=100000000000000000 PREMINT_MIN_COPIES=3 PREMINT_EARLY_LIMIT=5 PREMINT_CAP=8 \
PREMINT_WINDOW_LENGTH=3600 PREMINT_STREAM_LENGTH=864000 PREMINT_NOTICE_LENGTH=3600 \
PREMINT_ADVANCE_BPS=4000 PREMINT_ROYALTY_BPS=500 \
  forge script script/DeployPremint.s.sol --rpc-url "$RPC" --broadcast --unlocked --sender "$ARTIST" >"$TMP/deploy.log" 2>&1 \
  || { cat "$TMP/deploy.log" >&2; fail "deploy script failed"; }
RUN=broadcast/DeployPremint.s.sol/31337/run-latest.json
TOKEN="$(cast to-check-sum-address "$(jq -r '[.transactions[] | select(.contractName == "Premint")][0].contractAddress' "$RUN")")"
RENDERER="$(cast to-check-sum-address "$(jq -r '[.transactions[] | select(.contractName == "PremintRenderer")][0].contractAddress' "$RUN")")"
[ "$(cast code "$TOKEN" --rpc-url "$RPC")" != 0x ] || fail "token has no code"
eq "$(call "$TOKEN" 'renderer()(address)')" "$RENDERER" "renderer wired by the deploy"
eq "$(call "$TOKEN" 'artist()(address)')" "$ARTIST" "artist"
eq "$(call "$TOKEN" 'lockedPerToken()(uint256)')" 28500000000000000 "locked per token"
eq "$(call "$TOKEN" 'state()(uint8)')" 1 "state open"

# Early mint: 4 copies from 3 collectors. Wrong payment is refused.
reverts_as "$C1" "$TOKEN" 'mint(uint256)' 1 --value 1
send_as "$C1" "$TOKEN" 'mint(uint256)' 2 --value 100000000000000000
send_as "$C2" "$TOKEN" 'mint(uint256)' 1 --value "$PRICE"
send_as "$C3" "$TOKEN" 'mint(uint256)' 1 --value "$PRICE"
eq "$(call "$TOKEN" 'held()(uint256)')" 200000000000000000 "held after mints"
reverts_as "$C1" "$TOKEN" 'finalize()'

# Finalize one second after the window: fee booked, stream starts.
END="$(call "$TOKEN" 'windowEnd()(uint64)')"
T0=$((END + 1))
at "$T0"
send_as "$C2" "$TOKEN" 'finalize()'
eq "$(call "$TOKEN" 'streamStart()(uint64)')" "$T0" "stream start"
eq "$(call "$TOKEN" 'feeOwed()(uint256)')" 6000000000000000 "fee booked"
eq "$(call "$TOKEN" 'held()(uint256)')" 194000000000000000 "held after finalize"
eq "$(call "$TOKEN" 'state()(uint8)')" 4 "state streaming"

# The advance is claimable at once, by anyone, to the payout address. Ten
# seconds in, the claim is the escrow minus what four copies could exit for.
eq "$(call "$TOKEN" 'claimable()(uint256)')" 80000000000000000 "advance claimable at finalize"
at $((T0 + 10))
send_as "$C3" "$TOKEN" 'claim()'
eq "$(balance "$PAYOUT")" "$(python3 -c "L=28500000000000000; print(194000000000000000 - 4*(L - L*10//864000))")" "advance plus ten seconds of stream"

# Half way through the stream, token 1 exits for exactly half the locked part.
at $((T0 + 432000))
BEFORE="$(balance "$C1")"
RECEIPT="$(cast send "$TOKEN" 'exit(uint256)' 1 --unlocked --from "$C1" --rpc-url "$RPC" --json)"
eq "$(printf '%s\n' "$RECEIPT" | jq -r '.status')" 0x1 "exit status"
GAS_COST=$(( $(printf '%s\n' "$RECEIPT" | jq -r '.gasUsed') * $(printf '%s\n' "$RECEIPT" | jq -r '.effectiveGasPrice') ))
eq "$(( $(balance "$C1") - BEFORE + GAS_COST ))" "$(exit_value 432000)" "exit paid half the locked part"
reverts_as "$C2" "$TOKEN" 'exit(uint256)' 2
eq "$(call "$TOKEN" 'openSpots()(uint256)')" 1 "one open spot"

# Remint fills the spot with a new id at the full early price.
at $((T0 + 432001))
send_as "$LATE" "$TOKEN" 'remint()' --value "$PRICE"
eq "$(call "$TOKEN" 'ownerOf(uint256)(address)' 5)" "$LATE" "remint id 5"
eq "$(call "$TOKEN" 'valueOf(uint256)(uint256)' 5)" "$(call "$TOKEN" 'valueOf(uint256)(uint256)' 2)" "reminted copy matches the others"
eq "$(call "$TOKEN" 'feeOwed()(uint256)')" 7500000000000000 "remint fee booked"

# Art, public sale and last call. None of the art calls move ETH.
HELD="$(call "$TOKEN" 'held()(uint256)')"
send_as "$ARTIST" "$RENDERER" 'setArtwork(string,string)' 'ipfs://art' ''
send_as "$ARTIST" "$TOKEN" 'note(string,string)' 'done' ''
eq "$(call "$TOKEN" 'held()(uint256)')" "$HELD" "art actions move no escrow"
cast call "$TOKEN" 'tokenURI(uint256)(string)' 2 --rpc-url "$RPC" | tr -d '"' | sed 's/^data:application\/json;base64,//' | base64 -d >"$TMP/meta.json"
eq "$(jq -r '.image' "$TMP/meta.json")" 'ipfs://art' "artwork image"
eq "$(jq -r '.name' "$TMP/meta.json")" 'Future Work #2' "token name"
eq "$(jq -r '.attributes[0].value' "$TMP/meta.json")" 'Early' "early attribute"
reverts_as "$C1" "$TOKEN" 'openPublic(uint256)' "$PUBLIC_PRICE"
reverts_as "$ARTIST" "$TOKEN" 'openPublic(uint256)' 1
send_as "$ARTIST" "$TOKEN" 'openPublic(uint256)' "$PUBLIC_PRICE"
at $((T0 + 500000))
send_as "$ARTIST" "$TOKEN" 'lastCall()'
eq "$(call "$TOKEN" 'streamEnd()(uint64)')" $((T0 + 503600)) "notice end"
reverts_as "$LATE" "$TOKEN" 'remint()' --value "$PRICE"

# Public sale: capacity is the cap minus live copies.
eq "$(call "$TOKEN" 'publicCapacity()(uint256)')" 4 "public capacity"
send_as "$BUYER" "$TOKEN" 'mintPublic(uint256)' 4 --value 480000000000000000
reverts_as "$BUYER" "$TOKEN" 'mintPublic(uint256)' 1 --value "$PUBLIC_PRICE"
reverts_as "$BUYER" "$TOKEN" 'exit(uint256)' 6

# One second before the notice ends an exit still pays. At the end it does not.
at $((T0 + 503599))
send_as "$C2" "$TOKEN" 'exit(uint256)' 3
warp_to $((T0 + 503600))
eq "$(call "$TOKEN" 'exitValue()(uint256)')" 0 "exit value after the notice"
reverts_as "$C1" "$TOKEN" 'exit(uint256)' 2
send_as "$C2" "$TOKEN" 'claim()'
send_as "$C2" "$TOKEN" 'claimFee()'
eq "$(call "$TOKEN" 'held()(uint256)')" 0 "escrow empty"
eq "$(balance "$TOKEN")" 0 "nothing stranded in the token"
eq "$(balance "$FEE_TO")" 7500000000000000 "fee received"
# 5 early payments and 4 public ones in; two exits and the fee out.
eq "$(balance "$PAYOUT")" "$(python3 -c "L=28500000000000000; print(5*$PRICE + 4*$PUBLIC_PRICE - (L - L*432000//864000) - (L - L*503599//864000) - 7500000000000000)")" "artist total"
eq "$(call "$TOKEN" 'totalSupply()(uint256)')" 7 "live supply after the last exit"
eq "$(call "$TOKEN" 'state()(uint8)')" 5 "state ended"

# Freeze: the pointer locks, notes still work.
send_as "$ARTIST" "$RENDERER" 'lock()'
send_as "$ARTIST" "$TOKEN" 'freeze()'
reverts_as "$ARTIST" "$TOKEN" 'setRenderer(address)' "$ARTIST"
send_as "$ARTIST" "$TOKEN" 'note(string,string)' 'frozen' ''
eq "$(call "$TOKEN" 'noteCount()(uint64)')" 2 "notes"

echo "e2e-premint: ok"
