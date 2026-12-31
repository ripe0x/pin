#!/usr/bin/env bash
# Isolated Sepolia rehearsal. No mode edits the original factory.
set -euo pipefail
cd "$(dirname "$0")/.."
override=${RPC_URL:-${TBD_SEPOLIA_RPC_URL:-}}
source script/env/sepolia.env
source script/env/tbd.env
export ETH_RPC_URL="${override:-$RPC_URL}" FOUNDRY_PROFILE TBD_SENDER="$DEPLOYER"
[[ $CHAIN_ID == 11155111 && $(cast chain-id) == 11155111 && $WALLET_MODE == keystore && $LAND_PAUSED == true ]]
account=${DEPLOYER_ACCOUNT:-ripe0x}
wallet=(--account "$account")
if [[ -n ${DEPLOYER_PASSWORD_FILE:-} ]]; then
  [[ -r $DEPLOYER_PASSWORD_FILE ]] || exit 1
  wallet+=(--password-file "$DEPLOYER_PASSWORD_FILE")
fi
token=$(jq -er .tbdImplementation deployments.sepolia.json)
old=$(jq -er .tbdFactory deployments.sepolia.json)
fee=$TBD_FEE_RECIPIENT
folder=broadcast/DeployTBDRehearsal.s.sol/11155111
config=../.env.tbd-rehearsal
mode=${1:-plan}
eqaddr(){ [[ "$(echo "$1"|tr A-F a-f)" == "$(echo "$2"|tr A-F a-f)" ]] || { echo 'Address mismatch' >&2; exit 1; }; }
check(){
  [[ "$factory" =~ ^0x[0-9a-fA-F]{40}$ && "$renderer" =~ ^0x[0-9a-fA-F]{40}$ ]]
  if [[ $(echo "$factory"|tr A-F a-f) == $(echo "$old"|tr A-F a-f) ]];then exit 1;fi
  eqaddr "$(cast call "$factory" 'owner()(address)')" "$TBD_SENDER"
  eqaddr "$(cast call "$factory" 'implementation()(address)')" "$token"
  eqaddr "$(cast call "$factory" 'rendererImplementation()(address)')" "$renderer"
  eqaddr "$(cast call "$factory" 'feeRecipient()(address)')" "$fee"
  [[ $(cast call "$factory" 'feeBps()(uint16)') == 300 && $(cast call "$factory" 'exitGrace()(uint64)') == 300 ]]
  engine=$(cast call "$renderer" 'mount()(address)')
  [[ $(cast code "$engine") != 0x ]]
  cast call "$engine" 'svg(string,string,uint32,uint256)(string)' Intervals ripe.eth 21 1 | grep '<svg' >/dev/null
}
eqaddr "$TBD_SENDER" "$TBD_FACTORY_OWNER"
[[ $TBD_FEE_BPS == 300 ]]
if [[ ${DRY_RUN:-0} == 1 ]]; then mode=plan; fi
case "$mode" in
  open|pause|status)
    factory=$(sed -n 's/^NEXT_PUBLIC_TBD_FACTORY=//p' "$config")
    renderer=$(sed -n 's/^NEXT_PUBLIC_TBD_RENDERER=//p' "$config")
    check
    if [[ "$mode" != status ]];then
      pause=true; if [[ "$mode" == open ]];then pause=false;fi
      if [[ $(cast call "$factory" 'paused()(bool)') != "$pause" ]];then
        cast send "${wallet[@]}" --from "$TBD_SENDER" --chain 11155111 "$factory" 'setPaused(bool)' "$pause"
      fi
      [[ $(cast call "$factory" 'paused()(bool)') == "$pause" ]]
    fi
    echo "$factory paused=$(cast call "$factory" 'paused()(bool)') projects=$(cast call "$factory" 'projectCount()(uint256)')"
    exit ;;
  plan|deploy|resume|record) ;;
  *) echo "Use plan, deploy, resume, record, status, open or pause";exit 1;;
esac
[[ ! -e "$config" ]] || { echo "Existing rehearsal. Use status, open or pause.";exit 1; }
eqaddr "$(cast call "$old" 'implementation()(address)')" "$token"
target=script/DeployTBDRehearsal.s.sol
args=(script "$target" --rpc-url "$ETH_RPC_URL" --sender "$TBD_SENDER" --slow)
data=""
if [[ "$mode" == deploy || "$mode" == plan ]];then
  [[ ! -e "$folder/in-flight.json" ]] || { echo "Unresolved deployment. Use resume.";exit 1; }
  forge build src/tbd src/mount "$target"
  forge "${args[@]}" --gas-estimate-multiplier 130
  multiplier=$(python3 script/tbd-fast-receipts.py "$mode")
  echo "Sepolia · $TBD_SENDER · 15 sequential creations · gas multiplier $multiplier%"
  if [[ "$mode" == plan ]];then exit 0;fi
else
  data=$(python3 script/tbd-fast-receipts.py "$mode")
  if [[ $data == "resume "* ]]; then
    multiplier=${data#resume }
    args+=(--resume)
    data=""
  fi
fi
if [[ -z $data ]];then
  # One Forge process owns the keystore prompt for the entire batch.
  forge "${args[@]}" --broadcast "${wallet[@]}" --gas-estimate-multiplier "$multiplier"
  data=$(python3 script/tbd-fast-receipts.py record)
fi
read -r factory renderer block <<< "$data"
check
[[ $(cast call "$factory" 'paused()(bool)') == true && "$block" =~ ^[1-9][0-9]*$ ]]
set -C
cat >"$config" <<CONF
NEXT_PUBLIC_USE_SEPOLIA=1
NEXT_PUBLIC_TBD_REHEARSAL=1
NEXT_PUBLIC_TBD_FACTORY=$factory
NEXT_PUBLIC_TBD_RENDERER=$renderer
TBD_START_BLOCK=$block
CONF
mv "$folder/in-flight.json" "$folder/verified-$factory.json"
echo "Verified paused factory $factory. Public settings saved in $config"
