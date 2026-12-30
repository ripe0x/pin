#!/usr/bin/env bash
# TBD lifecycle against a local Anvil node, through the real deploy
# scripts, the real factory and real transactions. Never points at a public RPC and uses
# Anvil's unlocked accounts, so no key enters argv.
#
#   bash script/test/e2e-tbd-anvil.sh
set -euo pipefail

cd "$(dirname "$0")/../.."
for tool in anvil cast forge jq python3 node; do
  command -v "$tool" >/dev/null || { echo "missing $tool" >&2; exit 1; }
done

PORT="${ANVIL_PORT:-18547}"
RPC="http://127.0.0.1:$PORT"
ARTIST=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
C1=0x70997970C51812dc3A010C7d01b50e0d17dc79C8
C2=0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC
C3=0x90F79bf6EB2c4f870365E785982E1f101E93b906
PAYOUT=0x000000000000000000000000000000000000bEEF
FEE_TO=0x000000000000000000000000000000000000Fee5
LATE=0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc
BUYER=0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65
# Deploys and pays for it. Distinct from the artist, and gets no role.
DEPLOYER=0x976EA74026E726554dB657fA54763abd0C3a0aa9
# Sends the factory deployment. Gets no role either.
PND_DEPLOYER=0x14dC79964da2C08b23698B3D3cc7Ca32193d9955
# Owns the factory: the implementation pointer, the fee, the pause.
FACTORY_OWNER=0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f
PRICE=50000000000000000
PUBLIC_PRICE=120000000000000000
for dir in broadcast/DeployTBD{,Factory}.s.sol/31337; do
  [ ! -e "$dir" ] || { echo "use a fresh checkout to preserve $dir" >&2; exit 1; }
done
TMP="$(mktemp -d)"
ANVIL_PID=""
cleanup() {
  if [ -n "$ANVIL_PID" ]; then kill "$ANVIL_PID" 2>/dev/null || true; fi
  rm -rf "$TMP" broadcast/DeployTBD.s.sol/31337 broadcast/DeployTBDFactory.s.sol/31337
}
trap cleanup EXIT
fail() { echo "e2e-tbd: $*" >&2; exit 1; }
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
# What one early copy exits for after `$1` seconds of the thirty day stream.
exit_value() { python3 -c "L=28500000000000000; print(L - L*$1//2592000)"; }

if cast chain-id --rpc-url "$RPC" >/dev/null 2>&1; then fail "port $PORT already has an RPC server"; fi
anvil --host 127.0.0.1 --port "$PORT" --chain-id 31337 --silent >"$TMP/anvil.log" 2>&1 &
ANVIL_PID=$!
for _ in $(seq 1 40); do
  kill -0 "$ANVIL_PID" 2>/dev/null || fail 'Anvil exited before becoming ready'
  if [ "$(cast chain-id --rpc-url "$RPC" 2>/dev/null || true)" = 31337 ]; then break; fi
  sleep 0.25
done
eq "$(cast chain-id --rpc-url "$RPC")" 31337 "Anvil chain"

# The factory first, through its own script: 3% fee, a separate owner.
deploy_factory() {
  env TBD_FACTORY_OWNER="$FACTORY_OWNER" TBD_FEE_RECIPIENT="$FEE_TO" TBD_FEE_BPS=300 TBD_EXIT_GRACE=259200 "$@" \
    forge script script/DeployTBDFactory.s.sol --rpc-url "$RPC" --broadcast --unlocked --sender "$PND_DEPLOYER"
}
PND_NONCE="$(cast nonce "$PND_DEPLOYER" --rpc-url "$RPC")"
# 65836 bps would wrap to 300. A fee above the cap and a missing recipient are refused too.
if deploy_factory TBD_FEE_BPS=65836 >"$TMP/fbad1.log" 2>&1; then fail "an oversized factory fee was accepted"; fi
grep -q 'ValueOutOfRange' "$TMP/fbad1.log" || { cat "$TMP/fbad1.log" >&2; fail "oversized factory fee: wrong failure"; }
if deploy_factory TBD_FEE_BPS=1001 >"$TMP/fbad2.log" 2>&1; then fail "a fee above the cap was accepted"; fi
if deploy_factory -u TBD_FEE_RECIPIENT >"$TMP/fbad3.log" 2>&1; then fail "a missing fee recipient was accepted"; fi
# The exit grace is required and capped: no default, not past thirty days.
if deploy_factory -u TBD_EXIT_GRACE >"$TMP/fbad4.log" 2>&1; then fail "a missing exit grace was accepted"; fi
if deploy_factory TBD_EXIT_GRACE=2592001 >"$TMP/fbad6.log" 2>&1; then fail "an exit grace past the bound was accepted"; fi
eq "$(cast nonce "$PND_DEPLOYER" --rpc-url "$RPC")" "$PND_NONCE" "failed factory deploys sent nothing"

deploy_factory >"$TMP/factory.log" 2>&1 || { cat "$TMP/factory.log" >&2; fail "factory deploy script failed"; }
grep -q 'settings verified against chain state' "$TMP/factory.log" || fail "the factory script did not verify its settings"
logged() { grep -E "^ *$2: 0x" "$1" | tail -1 | grep -oE '0x[0-9a-fA-F]{40}'; }
FACTORY="$(cast to-check-sum-address "$(logged "$TMP/factory.log" 'TBDFactory')")"
IMPL="$(cast to-check-sum-address "$(logged "$TMP/factory.log" 'TBD implementation')")"
eq "$(call "$FACTORY" 'owner()(address)')" "$FACTORY_OWNER" "factory owner"
eq "$(call "$FACTORY" 'implementation()(address)')" "$IMPL" "factory implementation"
eq "$(call "$FACTORY" 'feeRecipient()(address)')" "$FEE_TO" "factory fee recipient"
eq "$(call "$FACTORY" 'feeBps()(uint16)')" 300 "factory fee"
eq "$(call "$FACTORY" 'exitGrace()(uint64)')" 259200 "factory exit grace"
# The implementation is not a project and can never be made into one.
reverts_as "$C1" "$IMPL" 'activate(address)' "$C1"
eq "$(call "$FACTORY" 'isProject(address)(bool)' "$IMPL")" false "the implementation is not a project"

# The project script reads its terms from the environment and the fee from
# the factory. These are the terms used below: 5 early of cap 8, minimum 3,
# one hour window, thirty day stream, advance 40%.
PROJECT_NAME='Future "Work" #50%20 \ 雪'
deploy_env() {
  env TBD_FACTORY="$FACTORY" TBD_NAME="$PROJECT_NAME" TBD_SYMBOL=FUTURE TBD_ARTIST="$ARTIST" \
    TBD_EARLY_PRICE="$PRICE" \
    TBD_MIN_PUBLIC_PRICE=100000000000000000 TBD_MIN_COPIES=3 TBD_EARLY_LIMIT=5 TBD_CAP=8 \
    TBD_WINDOW_LENGTH=3600 TBD_STREAM_LENGTH=2592000 \
    TBD_ADVANCE_BPS=4000 TBD_ROYALTY_BPS=500 "$@"
}
deploy() {
  deploy_env "$@" forge script script/DeployTBD.s.sol --rpc-url "$RPC" --broadcast --unlocked --sender "$DEPLOYER"
}
NONCE="$(cast nonce "$DEPLOYER" --rpc-url "$RPC")"

# Deployment and opening creation are separate owner decisions.
eq "$(call "$FACTORY" 'paused()(bool)')" true "factory starts paused"
if deploy >"$TMP/paused.log" 2>&1; then fail "created a project before opening"; fi
eq "$(cast nonce "$DEPLOYER" --rpc-url "$RPC")" "$NONCE" "paused creation sent nothing"
eq "$(call "$FACTORY" 'projectCount()(uint256)')" 0 "no projects before opening"
reverts_as "$PND_DEPLOYER" "$FACTORY" 'setPaused(bool)' false
send_as "$FACTORY_OWNER" "$FACTORY" 'setPaused(bool)' false
eq "$(call "$FACTORY" 'paused()(bool)')" false "owner opened creation"

# Bad input fails closed: nothing is sent. 69536 bps would wrap to 4000 if
# the script cut it down to sixteen bits. A zero stream, a public floor
# under the early price and a missing stream length are refused too.
if deploy TBD_ADVANCE_BPS=69536 >"$TMP/bad1.log" 2>&1; then fail "an oversized advance was accepted"; fi
grep -q 'ValueOutOfRange' "$TMP/bad1.log" || { cat "$TMP/bad1.log" >&2; fail "oversized advance: wrong failure"; }
if deploy TBD_STREAM_LENGTH=0 >"$TMP/bad2.log" 2>&1; then fail "a zero stream was accepted"; fi
if deploy TBD_MIN_PUBLIC_PRICE=49999999999999999 >"$TMP/bad3.log" 2>&1; then fail "a floor under the early price was accepted"; fi
if deploy_env -u TBD_STREAM_LENGTH forge script script/DeployTBD.s.sol --rpc-url "$RPC" --broadcast --unlocked \
  --sender "$DEPLOYER" >"$TMP/bad4.log" 2>&1; then fail "a missing stream length was accepted"; fi
eq "$(cast nonce "$DEPLOYER" --rpc-url "$RPC")" "$NONCE" "failed creates sent nothing"
eq "$(call "$FACTORY" 'projectCount()(uint256)')" 0 "failed creates made no project"

# Create through the real script, as a third party on the artist's behalf.
deploy >"$TMP/deploy.log" 2>&1 || { cat "$TMP/deploy.log" >&2; fail "deploy script failed"; }
grep -q 'advance (bps): 4000' "$TMP/deploy.log" || fail "the script did not print the resolved terms"
grep -q 'fee (bps, from the factory): 300' "$TMP/deploy.log" || fail "the script did not print the factory's fee"
grep -q 'payout (claims and royalties): chosen by the artist' "$TMP/deploy.log" || fail "the script did not say who names the payout"
grep -q 'terms verified against chain state' "$TMP/deploy.log" || fail "the script did not verify the deployed terms"
grep -q 'NOT ACTIVE' "$TMP/deploy.log" || fail "the script did not say the project is inactive"
TOKEN="$(cast to-check-sum-address "$(logged "$TMP/deploy.log" 'TBD')")"
RENDERER="$(cast to-check-sum-address "$(logged "$TMP/deploy.log" 'TBDRenderer')")"
eq "$(call "$FACTORY" 'isProject(address)(bool)' "$TOKEN")" true "the factory knows the project"
eq "$(call "$FACTORY" 'implementationOf(address)(address)' "$TOKEN")" "$IMPL" "recorded implementation"
# A project is a 45 byte minimal proxy that hard codes its implementation.
PROXY_CODE="0x363d3d373d3d3d363d73$(printf '%s' "${IMPL#0x}" | tr 'A-F' 'a-f')5af43d82803e903d91602b57fd5bf3"
eq "$(cast code "$TOKEN" --rpc-url "$RPC")" "$PROXY_CODE" "the project is a minimal proxy of the implementation"
eq "$(call "$TOKEN" 'feeRecipient()(address)')" "$FEE_TO" "the project carries the factory's fee recipient"
eq "$(call "$TOKEN" 'feeBps()(uint16)')" 300 "the project carries the factory's fee"
eq "$(call "$TOKEN" 'artist()(address)')" "$ARTIST" "artist"
# Whoever creates a project cannot choose where the money goes.
eq "$(call "$TOKEN" 'payout()(address)')" "$ARTIST" "payout is the artist until the artist names one"
eq "$(call "$TOKEN" 'advanceBps()(uint16)')" 4000 "advance"
eq "$(call "$TOKEN" 'lockedPerToken()(uint256)')" 28500000000000000 "locked per token"

# Consent. Created for the artist, the project takes no ETH and cannot be
# closed. Neither the creator nor the factory owner has any role in it.
eq "$(call "$TOKEN" 'state()(uint8)')" 0 "state inactive"
eq "$(call "$TOKEN" 'activated()(bool)')" false "not activated"
eq "$(call "$TOKEN" 'renderer()(address)')" "$RENDERER" "the factory wires the stock renderer"
eq "$(call "$RENDERER" 'token()(address)')" "$TOKEN" "the renderer is bound to this token"
reverts_as "$C1" "$TOKEN" 'mint(uint256)' 1 --value "$PRICE"
reverts_as "$C1" "$TOKEN" 'finalize()'
reverts_as "$DEPLOYER" "$TOKEN" 'activate(address)' "$DEPLOYER"
reverts_as "$DEPLOYER" "$TOKEN" 'setRenderer(address)' "$DEPLOYER"
reverts_as "$DEPLOYER" "$TOKEN" 'setPayout(address)' "$DEPLOYER"
reverts_as "$FACTORY_OWNER" "$TOKEN" 'activate(address)' "$FACTORY_OWNER"
reverts_as "$FACTORY_OWNER" "$TOKEN" 'setPayout(address)' "$FACTORY_OWNER"
reverts_as "$DEPLOYER" "$RENDERER" 'setArtwork(string,string)' 'ipfs://not-yours' ''
eq "$(balance "$TOKEN")" 0 "no ETH before activation"
send_as "$ARTIST" "$TOKEN" 'activate(address)' "$PAYOUT"
reverts_as "$ARTIST" "$TOKEN" 'activate(address)' "$ARTIST"
eq "$(call "$TOKEN" 'payout()(address)')" "$PAYOUT" "the artist named the payout at activation"
eq "$(call "$TOKEN" 'activated()(bool)')" true "activated"
eq "$(call "$TOKEN" 'state()(uint8)')" 2 "state open"
eq "$(( $(call "$TOKEN" 'windowEnd()(uint64)') - $(call "$TOKEN" 'windowStart()(uint64)') ))" 3600 "a full window from activation"

# Early mint: 4 copies for 3 collectors. Wrong payment is refused. One of
# them is bought by someone else for the collector, through the recipient form.
reverts_as "$C1" "$TOKEN" 'mint(uint256)' 1 --value 1
send_as "$C1" "$TOKEN" 'mint(uint256)' 1 --value "$PRICE"
send_as "$BUYER" "$TOKEN" 'mintTo(uint256,address)' 1 "$C1" --value "$PRICE"
eq "$(call "$TOKEN" 'ownerOf(uint256)(address)' 2)" "$C1" "the copy went to the recipient"
eq "$(call "$TOKEN" 'mintedBy(address)(uint256)' "$C1")" 2 "counted against the recipient"
eq "$(call "$TOKEN" 'mintedBy(address)(uint256)' "$BUYER")" 0 "not against the payer"
reverts_as "$C1" "$TOKEN" 'burn(uint256)' 1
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
eq "$(call "$TOKEN" 'state()(uint8)')" 5 "state streaming"
eq "$(call "$TOKEN" 'completedAt()(uint64)')" 0 "not complete"

# The advance is claimable at once, by anyone, to the payout address. Ten
# seconds in, the claim is the escrow minus what four copies could exit for.
eq "$(call "$TOKEN" 'claimable()(uint256)')" 80000000000000000 "advance claimable at finalize"
at $((T0 + 10))
send_as "$C3" "$TOKEN" 'claim()'
eq "$(balance "$PAYOUT")" "$(python3 -c "L=28500000000000000; print(194000000000000000 - 4*(L - L*10//2592000))")" "advance plus ten seconds of stream"

# Half way through the stream, token 1 exits for exactly half the locked part.
at $((T0 + 1296000))
BEFORE="$(balance "$C1")"
RECEIPT="$(cast send "$TOKEN" 'exit(uint256)' 1 --unlocked --from "$C1" --rpc-url "$RPC" --json)"
eq "$(printf '%s\n' "$RECEIPT" | jq -r '.status')" 0x1 "exit status"
GAS_COST=$(( $(printf '%s\n' "$RECEIPT" | jq -r '.gasUsed') * $(printf '%s\n' "$RECEIPT" | jq -r '.effectiveGasPrice') ))
eq "$(( $(balance "$C1") - BEFORE + GAS_COST ))" "$(exit_value 1296000)" "exit paid half the locked part"
reverts_as "$C2" "$TOKEN" 'exit(uint256)' 2
eq "$(call "$TOKEN" 'openSpots()(uint256)')" 1 "one open spot"

# Remint fills the spot with a new id at the full early price.
at $((T0 + 1296001))
send_as "$BUYER" "$TOKEN" 'remintTo(address)' "$LATE" --value "$PRICE"
eq "$(call "$TOKEN" 'ownerOf(uint256)(address)' 5)" "$LATE" "remint id 5, bought for someone else"
eq "$(call "$TOKEN" 'valueOf(uint256)(uint256)' 5)" "$(call "$TOKEN" 'valueOf(uint256)(uint256)' 2)" "reminted copy matches the others"
eq "$(call "$TOKEN" 'feeOwed()(uint256)')" 7500000000000000 "remint fee booked"

# Art and the public sale. None of the art calls move ETH.
HELD="$(call "$TOKEN" 'held()(uint256)')"
# Fetch the actual data URLs after clearing the stock renderer. A string
# comparison alone misses URLs whose JSON is cut off by a fragment.
send_as "$ARTIST" "$TOKEN" 'setRenderer(address)' 0x0000000000000000000000000000000000000000
TOKEN_URI="$(cast call "$TOKEN" 'tokenURI(uint256)(string)' 2 --rpc-url "$RPC")"
COLLECTION_URI="$(cast call "$TOKEN" 'contractURI()(string)' --rpc-url "$RPC")"
node --input-type=module - "$PROJECT_NAME" "$TOKEN_URI" "$COLLECTION_URI" <<'JS'
import assert from 'node:assert/strict';
const [name, token, collection] = process.argv.slice(2);
for (const [raw, expected] of [[token, name + " #2"], [collection, name]]) {
  const uri = JSON.parse(raw);
  assert.ok(uri.startsWith("data:application/json;base64,"));
  assert.deepEqual(await (await fetch(uri)).json(), {name: expected});
}
JS
send_as "$ARTIST" "$TOKEN" 'setRenderer(address)' "$RENDERER"
send_as "$ARTIST" "$RENDERER" 'setArtwork(string,string)' 'ipfs://art' ''
send_as "$ARTIST" "$TOKEN" 'note(string,string)' 'done' ''
eq "$(call "$TOKEN" 'held()(uint256)')" "$HELD" "art actions move no escrow"
cast call "$TOKEN" 'tokenURI(uint256)(string)' 2 --rpc-url "$RPC" | tr -d '"' | sed 's/^data:application\/json;base64,//' | base64 -d >"$TMP/meta.json"
eq "$(jq -r '.image' "$TMP/meta.json")" 'ipfs://art' "artwork image"
eq "$(jq -r '.name' "$TMP/meta.json")" "$PROJECT_NAME #2" "token name"
eq "$(jq -r '.attributes[0].value' "$TMP/meta.json")" 'Early' "early attribute"
reverts_as "$C1" "$TOKEN" 'openPublic(uint256)' "$PUBLIC_PRICE"
reverts_as "$ARTIST" "$TOKEN" 'openPublic(uint256)' 1
send_as "$ARTIST" "$TOKEN" 'openPublic(uint256)' "$PUBLIC_PRICE"
eq "$(call "$TOKEN" 'publicFeePerToken()(uint256)')" 3600000000000000 "3% fee per public copy"
# The artist can move the public price, never below the floor. A buyer
# sending the old price is refused, not overcharged.
reverts_as "$C1" "$TOKEN" 'setPublicPrice(uint256)' 200000000000000000
reverts_as "$ARTIST" "$TOKEN" 'setPublicPrice(uint256)' 99999999999999999
send_as "$ARTIST" "$TOKEN" 'setPublicPrice(uint256)' 200000000000000000
eq "$(call "$TOKEN" 'publicFeePerToken()(uint256)')" 6000000000000000 "the fee follows the price"
reverts_as "$BUYER" "$TOKEN" 'mintPublic(uint256)' 1 --value "$PUBLIC_PRICE"
send_as "$ARTIST" "$TOKEN" 'setPublicPrice(uint256)' "$PUBLIC_PRICE"
eq "$(call "$TOKEN" 'publicPrice()(uint256)')" "$PUBLIC_PRICE" "price moved back"
reverts_as "$ARTIST" "$TOKEN" 'openPublic(uint256)' "$PUBLIC_PRICE"
reverts_as "$LATE" "$TOKEN" 'remint()' --value "$PRICE"

# Public sale: capacity is the cap minus live copies.
eq "$(call "$TOKEN" 'publicCapacity()(uint256)')" 4 "public capacity"
FEE_BEFORE="$(call "$TOKEN" 'feeOwed()(uint256)')"
send_as "$BUYER" "$TOKEN" 'mintPublic(uint256)' 4 --value 480000000000000000
eq "$(( $(call "$TOKEN" 'feeOwed()(uint256)') - FEE_BEFORE ))" 14400000000000000 "public fee booked"
eq "$(call "$TOKEN" 'publicProceeds()(uint256)')" 465600000000000000 "public proceeds after the fee"
reverts_as "$BUYER" "$TOKEN" 'mintPublic(uint256)' 1 --value "$PUBLIC_PRICE"
reverts_as "$BUYER" "$TOKEN" 'exit(uint256)' 6

# While the stream runs a copy still has value. This one leaves
# through the value interface (draft ERC-8060): burn pays exactly valueOf.
eq "$(call "$TOKEN" 'supportsInterface(bytes4)(bool)' 0x88495fe7)" true "IERC721Value advertised"
at $((T0 + 2104799))
BEFORE="$(balance "$C2")"
RECEIPT="$(cast send "$TOKEN" 'burn(uint256)' 3 --unlocked --from "$C2" --rpc-url "$RPC" --json)"
eq "$(printf '%s\n' "$RECEIPT" | jq -r '.status')" 0x1 "burn status"
GAS_COST=$(( $(printf '%s\n' "$RECEIPT" | jq -r '.gasUsed') * $(printf '%s\n' "$RECEIPT" | jq -r '.effectiveGasPrice') ))
eq "$(( $(balance "$C2") - BEFORE + GAS_COST ))" "$(exit_value 2104799)" "burn paid the copy's value"
# The artist marks the work complete, a second later. Only the artist can,
# once. Exits stay open three more days on the same curve, then end, well
# before the thirty day stream runs out.
reverts_as "$C1" "$TOKEN" 'complete()'
eq "$(call "$TOKEN" 'streamEnd()(uint64)')" $((T0 + 2592000)) "the stream still has its full length"
at $((T0 + 2104800))
send_as "$ARTIST" "$TOKEN" 'complete()'
eq "$(call "$TOKEN" 'exitGrace()(uint64)')" 259200 "the project's grace is the factory's three days"
eq "$(call "$TOKEN" 'streamEnd()(uint64)')" $((T0 + 2364000)) "exits end three days after the artist completed"
eq "$(call "$TOKEN" 'completedAt()(uint64)')" $((T0 + 2104800)) "completed at"
reverts_as "$ARTIST" "$TOKEN" 'complete()'
eq "$(call "$TOKEN" 'exitValue()(uint256)')" "$(exit_value 2104800)" "the call changes no value"
warp_to $((T0 + 2363999))
eq "$(call "$TOKEN" 'exitValue()(uint256)')" "$(exit_value 2363999)" "exit value in the last second of the grace"
eq "$(call "$TOKEN" 'state()(uint8)')" 5 "still streaming through the grace"
warp_to $((T0 + 2364000))
eq "$(call "$TOKEN" 'exitValue()(uint256)')" 0 "exit value after the grace"
reverts_as "$C1" "$TOKEN" 'exit(uint256)' 2
send_as "$C2" "$TOKEN" 'claim()'
send_as "$C2" "$TOKEN" 'claimFee()'
eq "$(call "$TOKEN" 'held()(uint256)')" 0 "escrow empty"
eq "$(balance "$TOKEN")" 0 "nothing stranded in the token"
eq "$(balance "$FEE_TO")" 21900000000000000 "fee received: 5 early copies and 4 public ones"
# 5 early payments and 4 public ones in; two exits and the fees out.
eq "$(balance "$PAYOUT")" "$(python3 -c "L=28500000000000000; print(5*$PRICE + 4*$PUBLIC_PRICE - (L - L*1296000//2592000) - (L - L*2104799//2592000) - 21900000000000000)")" "artist total"
eq "$(call "$TOKEN" 'totalSupply()(uint256)')" 7 "live supply after the last exit"
eq "$(call "$TOKEN" 'state()(uint8)')" 6 "state ended"

# After the end a copy is worth nothing. Burn destroys it and moves no ETH,
# for an early copy and for a public one. Only the holder can.
eq "$(call "$TOKEN" 'valueOf(uint256)(uint256)' 2)" 0 "an early copy is worth nothing after the end"
eq "$(call "$TOKEN" 'valueOf(uint256)(uint256)' 6)" 0 "a public copy is worth nothing"
reverts_as "$C2" "$TOKEN" 'burn(uint256)' 2
send_as "$C1" "$TOKEN" 'burn(uint256)' 2
send_as "$BUYER" "$TOKEN" 'burn(uint256)' 6
eq "$(balance "$TOKEN")" 0 "burning for nothing moved no ETH"
eq "$(call "$TOKEN" 'liveEarly()(uint256)')" 2 "live early copies"
eq "$(call "$TOKEN" 'livePublic()(uint256)')" 3 "live public copies"
eq "$(call "$TOKEN" 'totalSupply()(uint256)')" 5 "live supply after two burns"

# Permanence takes two locks. Either one alone leaves the output loose.
[ "$(call "$RENDERER" 'firstPublishedAt()(uint64)')" != 0 ] || fail "first publication not recorded"
send_as "$ARTIST" "$RENDERER" 'lockArtwork()'
reverts_as "$ARTIST" "$RENDERER" 'setArtwork(string,string)' 'ipfs://other' ''
eq "$(call "$TOKEN" 'rendererFrozen()(bool)')" false "the pointer is still loose"
send_as "$ARTIST" "$TOKEN" 'freezeRenderer()'
reverts_as "$ARTIST" "$TOKEN" 'setRenderer(address)' "$ARTIST"
eq "$(call "$RENDERER" 'artworkLocked()(bool)')" true "artwork locked"
eq "$(call "$TOKEN" 'rendererFrozen()(bool)')" true "renderer frozen"
send_as "$ARTIST" "$TOKEN" 'note(string,string)' 'final' ''
eq "$(call "$TOKEN" 'noteCount()(uint64)')" 2 "notes still work"

# Upgrade path. The owner points the factory at a new implementation and
# changes the fee and the exit grace. None of it reaches the project above.
reverts_as "$DEPLOYER" "$FACTORY" 'setImplementation(address)' "$RENDERER"
reverts_as "$DEPLOYER" "$FACTORY" 'setFee(address,uint16)' "$DEPLOYER" 1000
reverts_as "$DEPLOYER" "$FACTORY" 'setExitGrace(uint64)' 604800
reverts_as "$FACTORY_OWNER" "$FACTORY" 'setExitGrace(uint64)' 2592001
forge create src/tbd/TBD.sol:TBD --rpc-url "$RPC" --unlocked --from "$PND_DEPLOYER" --broadcast >"$TMP/impl2.log" 2>&1 ||
  { cat "$TMP/impl2.log" >&2; fail "second implementation deploy failed"; }
IMPL2="$(cast to-check-sum-address "$(grep -E 'Deployed to:' "$TMP/impl2.log" | grep -oE '0x[0-9a-fA-F]{40}')")"
send_as "$FACTORY_OWNER" "$FACTORY" 'setImplementation(address)' "$IMPL2"
send_as "$FACTORY_OWNER" "$FACTORY" 'setFee(address,uint16)' "$FEE_TO" 500
send_as "$FACTORY_OWNER" "$FACTORY" 'setExitGrace(uint64)' 604800
eq "$(call "$FACTORY" 'implementation()(address)')" "$IMPL2" "factory points at the new implementation"
eq "$(cast code "$TOKEN" --rpc-url "$RPC")" "$PROXY_CODE" "the existing project's code did not change"
eq "$(call "$FACTORY" 'implementationOf(address)(address)' "$TOKEN")" "$IMPL" "the existing project keeps its implementation"
eq "$(call "$TOKEN" 'feeBps()(uint16)')" 300 "the existing project keeps its fee"
eq "$(call "$TOKEN" 'exitGrace()(uint64)')" 259200 "the existing project keeps its exit grace"
eq "$(call "$TOKEN" 'totalSupply()(uint256)')" 5 "the existing project still answers"
deploy >"$TMP/deploy2.log" 2>&1 || { cat "$TMP/deploy2.log" >&2; fail "second create failed"; }
TOKEN2="$(cast to-check-sum-address "$(logged "$TMP/deploy2.log" 'TBD')")"
eq "$(call "$FACTORY" 'implementationOf(address)(address)' "$TOKEN2")" "$IMPL2" "a new project uses the new implementation"
eq "$(call "$TOKEN2" 'feeBps()(uint16)')" 500 "a new project carries the new fee"
eq "$(call "$TOKEN2" 'exitGrace()(uint64)')" 604800 "a new project carries the new exit grace"
eq "$(call "$FACTORY" 'projectCount()(uint256)')" 2 "two projects"
# Paused: nothing new, nothing old affected.
send_as "$FACTORY_OWNER" "$FACTORY" 'setPaused(bool)' true
if deploy >"$TMP/deploy3.log" 2>&1; then fail "a paused factory created a project"; fi
eq "$(call "$FACTORY" 'projectCount()(uint256)')" 2 "still two projects"

echo "e2e-tbd: ok"
