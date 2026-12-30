#!/usr/bin/env bash
# script/deploy-tbd.sh against a local Anvil node: a dry run writes nothing,
# a real run records exactly what is on chain, bad settings stop before a
# record exists, and the mainnet guards hold.
#
#   bash script/test/deploy-tbd-anvil.sh
set -euo pipefail

cd "$(dirname "$0")/../.."
for tool in anvil cast forge jq; do
  command -v "$tool" >/dev/null || { echo "missing $tool" >&2; exit 1; }
done

PORT="${ANVIL_PORT:-18549}"
RPC="http://127.0.0.1:$PORT"
DEPLOYER=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
FEE_TO=0xea194A186EBe76A84E2B2027f5f23F81939c05AD
for dir in broadcast/DeployTBD{,Factory}.s.sol/31337; do
  [ ! -e "$dir" ] || { echo "use a fresh checkout to preserve $dir" >&2; exit 1; }
done
TMP="$(mktemp -d)"
ANVIL_PID=""
RECORD=deployments.anvil.json
[ ! -f "$RECORD" ] || cp "$RECORD" "$TMP/record.backup"
cleanup() {
  if [ -n "$ANVIL_PID" ]; then kill "$ANVIL_PID" 2>/dev/null || true; fi
  if [ -f "$TMP/record.backup" ]; then cp "$TMP/record.backup" "$RECORD"; else rm -f "$RECORD"; fi
  rm -rf "$TMP" broadcast/DeployTBDFactory.s.sol/31337
}
trap cleanup EXIT
fail() { echo "deploy-tbd-anvil: $*" >&2; exit 1; }
eq() { [ "$1" = "$2" ] || fail "$3: got $1, expected $2"; }
call() { cast call "$1" "$2" "${@:3}" --rpc-url "$RPC" | cut -d ' ' -f 1; }

if cast chain-id --rpc-url "$RPC" >/dev/null 2>&1; then fail "port $PORT already has an RPC server"; fi
anvil --host 127.0.0.1 --port "$PORT" --chain-id 31337 --silent >"$TMP/anvil.log" 2>&1 &
ANVIL_PID=$!
for _ in $(seq 1 40); do
  kill -0 "$ANVIL_PID" 2>/dev/null || fail 'Anvil exited before becoming ready'
  if [ "$(cast chain-id --rpc-url "$RPC" 2>/dev/null || true)" = 31337 ]; then break; fi
  sleep 0.25
done
export RPC_URL="$RPC"
rm -f "$RECORD"
NONCE="$(cast nonce "$DEPLOYER" --rpc-url "$RPC")"

# Wrong name, and a chain that is not the one the name means.
if bash script/deploy-tbd.sh goerli >"$TMP/name.log" 2>&1; then fail "an unknown target was accepted"; fi
if bash script/deploy-tbd.sh sepolia >"$TMP/chain.log" 2>&1; then fail "sepolia ran against a local chain"; fi
grep -q 'reports chain id 31337, expected 11155111' "$TMP/chain.log" || fail "wrong chain: wrong refusal"
# Mainnet never takes settings from the shell, whatever the chain.
if TBD_FEE_BPS=0 bash script/deploy-tbd.sh mainnet >"$TMP/main.log" 2>&1; then fail "mainnet took a fee from the shell"; fi
grep -q 'mainnet takes its settings from' "$TMP/main.log" || fail "mainnet override: wrong refusal"

# A dry run sends nothing and writes nothing.
DRY_RUN=1 bash script/deploy-tbd.sh anvil >"$TMP/dry.log" 2>&1 || { cat "$TMP/dry.log" >&2; fail "dry run failed"; }
grep -q 'dry run complete for anvil' "$TMP/dry.log" || fail "dry run did not finish"
eq "$(cast nonce "$DEPLOYER" --rpc-url "$RPC")" "$NONCE" "a dry run sent nothing"
[ ! -f "$RECORD" ] || fail "a dry run wrote a record"

# Settings the contracts refuse stop the deploy before any record exists.
if TBD_FEE_BPS=1001 bash script/deploy-tbd.sh anvil >"$TMP/bad1.log" 2>&1; then fail "a fee above the cap deployed"; fi
if TBD_EXIT_GRACE=2592001 bash script/deploy-tbd.sh anvil >"$TMP/bad2.log" 2>&1; then fail "an exit grace above the cap deployed"; fi
if TBD_FEE_BPS=65836 bash script/deploy-tbd.sh anvil >"$TMP/bad3.log" 2>&1; then fail "an oversized fee deployed"; fi
eq "$(cast nonce "$DEPLOYER" --rpc-url "$RPC")" "$NONCE" "refused deploys sent nothing"
[ ! -f "$RECORD" ] || fail "a refused deploy wrote a record"

# The real thing, with a record that already holds other keys.
echo '{"launcherV2":"0x0000000000000000000000000000000000000001","txHashes":{"launcherV2":"0xabc"}}' >"$RECORD"
bash script/deploy-tbd.sh anvil >"$TMP/deploy.log" 2>&1 || { cat "$TMP/deploy.log" >&2; fail "deploy failed"; }
grep -q "all three deployed runtimes match" "$TMP/deploy.log" || fail "runtime verification missing"
if grep -Fq "$RPC" "$TMP/deploy.log"; then fail "RPC URL in deployment log"; fi
grep -q "deploy complete for anvil: $RECORD" "$TMP/deploy.log" || fail "deploy did not finish"
eq "$(cast nonce "$DEPLOYER" --rpc-url "$RPC")" "$((NONCE + 3))" "three transactions"
FACTORY="$(jq -r .tbdFactory "$RECORD")"
IMPL="$(jq -r .tbdImplementation "$RECORD")"
RIMPL="$(jq -r .tbdRendererImplementation "$RECORD")"
eq "$(jq -r .chainId "$RECORD")" 31337 "recorded chain id"
eq "$(jq -r .launcherV2 "$RECORD")" 0x0000000000000000000000000000000000000001 "other keys are kept"
eq "$(jq -r .txHashes.launcherV2 "$RECORD")" 0xabc "other tx hashes are kept"
for key in tbdImplementation tbdRendererImplementation tbdFactory; do
  tx="$(jq -r ".txHashes.$key" "$RECORD")"
  eq "$(cast to-check-sum-address "$(cast receipt "$tx" --json --rpc-url "$RPC" | jq -r .contractAddress)")" "$(jq -r ".$key" "$RECORD")" "$key matches its receipt"
done
eq "$(jq -r .tbdFactoryDeployBlock "$RECORD")" "$(cast to-dec "$(cast receipt "$(jq -r .txHashes.tbdImplementation "$RECORD")" --json --rpc-url "$RPC" | jq -r .blockNumber)")" "first deploy block"
eq "$(call "$FACTORY" 'owner()(address)')" "$DEPLOYER" "on a local chain the deployer owns the factory"
eq "$(call "$FACTORY" 'implementation()(address)')" "$IMPL" "implementation"
eq "$(call "$FACTORY" 'rendererImplementation()(address)')" "$RIMPL" "renderer implementation"
eq "$(call "$FACTORY" 'feeRecipient()(address)')" "$FEE_TO" "fee recipient"
eq "$(call "$FACTORY" 'feeBps()(uint16)')" 300 "fee"
eq "$(call "$FACTORY" 'exitGrace()(uint64)')" 259200 "exit grace, three days"
eq "$(call "$FACTORY" 'paused()(bool)')" true "creation paused at deployment"

# Settings from the shell reach the chain on a test network.
TBD_FACTORY_OWNER=0x70997970C51812dc3A010C7d01b50e0d17dc79C8 TBD_FEE_BPS=0 TBD_EXIT_GRACE=0 \
  bash script/deploy-tbd.sh anvil >"$TMP/deploy2.log" 2>&1 || { cat "$TMP/deploy2.log" >&2; fail "second deploy failed"; }
FACTORY2="$(jq -r .tbdFactory "$RECORD")"
[ "$FACTORY2" != "$FACTORY" ] || fail "the record did not move to the new factory"
eq "$(call "$FACTORY2" 'owner()(address)')" 0x70997970C51812dc3A010C7d01b50e0d17dc79C8 "owner from the shell"
eq "$(call "$FACTORY2" 'feeBps()(uint16)')" 0 "no fee"
eq "$(call "$FACTORY2" 'exitGrace()(uint64)')" 0 "no exit grace"
eq "$(call "$FACTORY2" 'paused()(bool)')" true "creation paused with a separate owner"

echo "deploy-tbd-anvil: ok"
