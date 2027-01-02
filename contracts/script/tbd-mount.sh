#!/usr/bin/env bash
# Mainnet Empty Mount. Deploys the 14 shared Mount creations through the same
# forge script and receipt guard as the Sepolia rehearsal, then points the
# existing factory at the new renderer in a separate transaction.
#
# Usage: script/tbd-mount.sh <plan|deploy|resume|verify|point|status>
#
#   plan    simulate, measure gas on the node, check the balance. No wallet.
#   deploy  sign the 14 creations with one keystore prompt, then record them.
#   resume  reconcile receipts after a partial deploy and finish it.
#   verify  submit Plain, Repeat, Outline and the renderer to Etherscan.
#   point   factory.setRendererImplementation(new renderer). One transaction.
#   status  read the factory and the recorded Mount.
#
# RPC_URL may name a loopback Anvil fork of mainnet for a rehearsal. There the
# deployer is impersonated, the branch check is skipped, broadcasts go to
# broadcast/fork and deployments.mainnet.json is never written.
set -euo pipefail
cd "$(dirname "$0")/.."
override=${RPC_URL:-}
source script/env/mainnet.env
source script/env/tbd.env
export ETH_RPC_URL="${override:-$RPC_URL}" FOUNDRY_PROFILE TBD_SENDER="$DEPLOYER"
export TBD_DEPLOY_SCRIPT=DeployTBDMount.s.sol TBD_CHAIN_ID=1
mode=${1:-plan}
case "$mode" in plan|deploy|resume|verify|point|status) ;; *) echo "Use plan, deploy, resume, verify, point or status"; exit 1;; esac

fork=0
if [[ $ETH_RPC_URL =~ ^http://(127\.0\.0\.1|localhost):[0-9]+/?$ ]]; then fork=1; fi
eqaddr(){ [[ "$(echo "$1"|tr A-F a-f)" == "$(echo "$2"|tr A-F a-f)" ]] || { echo "Address mismatch: $1 $2" >&2; exit 1; }; }
[[ $CHAIN_ID == 1 && $(cast chain-id) == 1 && $WALLET_MODE == keystore ]] || { echo "Expected mainnet" >&2; exit 1; }
eqaddr "$TBD_SENDER" "$TBD_FACTORY_OWNER"

record=deployments.mainnet.json
factory=$(jq -er .tbdFactory "$record")
stock=$(jq -er .tbdRendererImplementation "$record")
eqaddr "$(cast call "$factory" 'owner()(address)')" "$TBD_SENDER"
eqaddr "$(cast call "$factory" 'implementation()(address)')" "$(jq -er .tbdImplementation "$record")"

if [[ $fork == 1 ]]; then
  export FOUNDRY_BROADCAST=broadcast/fork
  cast rpc anvil_impersonateAccount "$TBD_SENDER" >/dev/null
  wallet=(--unlocked)
else
  wallet=(--account "${DEPLOYER_ACCOUNT:-ripe0x}")
  if [[ -n ${DEPLOYER_PASSWORD_FILE:-} ]]; then
    [[ -r $DEPLOYER_PASSWORD_FILE ]] || exit 1
    wallet+=(--password-file "$DEPLOYER_PASSWORD_FILE")
  fi
fi
folder=${FOUNDRY_BROADCAST:-broadcast}/$TBD_DEPLOY_SCRIPT/1
export TBD_BROADCAST_DIR=${FOUNDRY_BROADCAST:-broadcast}

# A real signature needs the exact fetched main. Only the record may differ,
# and only once the creations it describes are mined.
if [[ $fork == 0 && $mode =~ ^(deploy|resume|point)$ ]]; then
  [[ $(git branch --show-current) == main ]] || { echo "Run from main" >&2; exit 1; }
  git fetch --quiet origin main
  [[ $(git rev-parse HEAD) == $(git rev-parse origin/main) ]] || { echo "main is not origin/main" >&2; exit 1; }
  dirty=$(git status --porcelain --untracked-files=all -- :/)
  [[ -z $dirty || ( $mode != deploy && $dirty == " M contracts/$record" ) ]] || { echo "Working tree is not clean" >&2; exit 1; }
fi

# The SVG digest is the gallery fixture in apps/web/src/components/tbd/token-preview.test.ts.
check(){
  eqaddr "$(cast call "$renderer" 'mount()(address)')" "$engine"
  local svg
  svg=$(cast call "$engine" 'svg(string,string,uint32,uint256)(string)' Intervals ripe 32 3)
  [[ $(python3 -c 'import sys,json,hashlib;print(hashlib.sha256(json.loads(sys.stdin.read()).encode()).hexdigest())' <<<"$svg") == \
     d3876bf8e4e0e47712d28156ac7575d8e566b77b4d4215245b956e09f465c7a6 ]] || { echo "Mount SVG differs from the fixture" >&2; exit 1; }
}
recorded(){
  renderer=$(jq -er .tbdMountRendererImplementation "$record" 2>/dev/null) || {
    [[ $fork == 1 ]] && renderer=$(ls "$folder"/verified-*.json 2>/dev/null | sed -n 's/.*verified-\(0x[0-9a-f]*\)\.json/\1/p' | tail -1)
  }
  [[ ${renderer:-} =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo "No recorded Mount. Deploy first." >&2; exit 1; }
  engine=$(cast call "$renderer" 'mount()(address)')
  check
}

case "$mode" in
  status)
    echo "factory $factory paused=$(cast call "$factory" 'paused()(bool)') projects=$(cast call "$factory" 'projectCount()(uint256)')"
    echo "renderer implementation $(cast call "$factory" 'rendererImplementation()(address)') (stock $stock)"
    if recorded 2>/dev/null; then echo "Mount renderer $renderer engine $engine: SVG matches"; fi
    exit ;;
  verify)
    [[ $fork == 0 ]] || { echo "Nothing to verify on a fork"; exit 1; }
    : "${ETHERSCAN_API_KEY:?Export ETHERSCAN_API_KEY}"
    recorded
    forge verify-contract "$(jq -er .tbdMountPlain "$record")" src/mount/Plain.sol:Plain --chain mainnet --watch
    forge verify-contract "$(jq -er .tbdMountRepeat "$record")" src/mount/Repeat.sol:Repeat --chain mainnet --watch
    forge verify-contract "$engine" src/mount/Outline.sol:Outline --chain mainnet --guess-constructor-args --watch
    forge verify-contract "$renderer" src/tbd/TBDMountRenderer.sol:TBDMountRenderer --chain mainnet \
      --constructor-args "$(cast abi-encode 'c(address)' "$engine")" --watch
    exit ;;
  point)
    recorded
    current=$(cast call "$factory" 'rendererImplementation()(address)')
    if [[ $(echo "$current"|tr A-F a-f) != $(echo "$renderer"|tr A-F a-f) ]]; then
      eqaddr "$current" "$stock"
      echo "Mainnet · factory $factory · setRendererImplementation($renderer) · value 0"
      echo "Every project created afterwards uses the Empty Mount. Existing projects keep their renderer."
      cast send "${wallet[@]}" --from "$TBD_SENDER" --chain 1 "$factory" 'setRendererImplementation(address)' "$renderer"
    fi
    eqaddr "$(cast call "$factory" 'rendererImplementation()(address)')" "$renderer"
    echo "factory $factory renderer implementation $renderer paused=$(cast call "$factory" 'paused()(bool)')"
    exit ;;
esac

target=script/$TBD_DEPLOY_SCRIPT
args=(script "$target" --rpc-url "$ETH_RPC_URL" --sender "$TBD_SENDER" --slow)
data=""
if [[ $mode == plan || $mode == deploy ]]; then
  [[ ! -e "$folder/in-flight.json" ]] || { echo "Unresolved deployment. Use resume." >&2; exit 1; }
  if [[ $fork == 0 ]] && jq -e .tbdMountRendererImplementation "$record" >/dev/null; then
    echo "Mount already recorded" >&2; exit 1
  fi
  forge build src/tbd src/mount "$target"
  forge "${args[@]}" --gas-estimate-multiplier 130 >/dev/null
  # Measure first, then open the journal only once the balance is known to cover the batch.
  multiplier=$(python3 script/tbd-fast-receipts.py plan)
  # Forge reserves gas limit × twice the base fee, but only gas used is charged, one creation
  # at a time. Require the balance to cover the expected gas at a quarter above today's base fee.
  read -r limit gas <<<"$(python3 - "$folder/dry-run/run-latest.json" "$multiplier" <<'PY'
import json, sys
txs = json.load(open(sys.argv[1]))["transactions"]
m = int(sys.argv[2])
limit = sum(int(t["transaction"]["gas"], 16) for t in txs) * m // 130
print(limit, limit * 100 // (130 if m == 130 else 125))
PY
)"
  base=$(cast base-fee)
  balance=$(cast balance "$TBD_SENDER")
  echo "Mainnet · $TBD_SENDER · 14 sequential creations · about $gas gas · limit $limit"
  echo "Expected cost $(cast from-wei $((gas * base))) ETH at $(cast from-wei "$base" gwei) gwei. Balance $(cast from-wei "$balance") ETH covers a base fee up to $(cast from-wei $((balance / gas)) gwei) gwei."
  python3 -c "import sys; sys.exit(int(sys.argv[1]) < int(sys.argv[2]) * int(sys.argv[3]) * 5 // 4)" "$balance" "$gas" "$base" ||
    { echo "Top up the deployer: the balance leaves under 25% headroom over today's base fee" >&2; exit 1; }
  if [[ $mode == plan ]]; then exit 0; fi
  GAS_ESTIMATE_MULTIPLIER=$multiplier python3 script/tbd-fast-receipts.py deploy >/dev/null
else
  data=$(python3 script/tbd-fast-receipts.py "$mode")
  if [[ $data == "resume "* ]]; then
    multiplier=${data#resume }
    args+=(--resume)
    data=""
  fi
fi
if [[ -z $data ]]; then
  # One forge process owns the keystore prompt for the whole batch.
  forge "${args[@]}" --broadcast "${wallet[@]}" --gas-estimate-multiplier "$multiplier"
  data=$(python3 script/tbd-fast-receipts.py record)
fi
read -r renderer engine block <<<"$data"
check
if [[ $fork == 0 ]]; then
  tmp=$(mktemp "$folder/record.XXXXXX")
  python3 - "$folder/run-latest.json" "$renderer" "$engine" "$block" <"$record" >"$tmp" <<'PY'
import json, sys
record = json.load(sys.stdin)
txs = json.load(open(sys.argv[1]))["transactions"]
addresses = [t["contractAddress"] for t in txs]
record.update(tbdMountPages=addresses[:10], tbdMountPlain=addresses[10], tbdMountRepeat=addresses[11],
              tbdMountEngine=sys.argv[3], tbdMountRendererImplementation=sys.argv[2],
              tbdMountDeployBlock=int(sys.argv[4]))
record["txHashes"]["tbdMount"] = [t["hash"] for t in txs]
print(json.dumps(record, indent=2))
PY
  mv "$tmp" "$record"
fi
mv "$folder/in-flight.json" "$folder/verified-$renderer.json"
echo "Verified Mount renderer $renderer, engine $engine, block $block. The factory still uses $stock."
