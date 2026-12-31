#!/usr/bin/env bash
# Isolated Sepolia rehearsal. No mode edits the original factory.
set -euo pipefail
cd "$(dirname "$0")/.."
export ETH_RPC_URL="${TBD_SEPOLIA_RPC_URL:?Set the Sepolia RPC}"
: "${TBD_SENDER:?Set the deployer address}"
[[ "$TBD_SENDER" =~ ^0x[0-9a-fA-F]{40}$ && $(cast chain-id) == 11155111 ]] || exit 1
token=0x89046F5C1d957805140b9a79ded9d2740Bb8b231
old=0xB80E364F66938E315E2f124d2BBf140D8c0c59a7
fee=0xea194A186EBe76A84E2B2027f5f23F81939c05AD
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
case "$mode" in
  open|pause|status)
    factory=$(sed -n 's/^NEXT_PUBLIC_TBD_FACTORY=//p' "$config")
    renderer=$(sed -n 's/^NEXT_PUBLIC_TBD_RENDERER=//p' "$config")
    check
    if [[ "$mode" != status ]];then
      pause=true; if [[ "$mode" == open ]];then pause=false;fi
      if [[ $(cast call "$factory" 'paused()(bool)') != "$pause" ]];then
        cast send --account "${TBD_ACCOUNT:?Foundry keystore name}" --from "$TBD_SENDER" --chain 11155111 "$factory" 'setPaused(bool)' "$pause"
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
if [[ "$mode" != record ]];then
  forge build src/tbd src/mount script/DeployTBDRehearsal.s.sol
  opts=()
  if [[ "$mode" != plan ]];then
    opts+=(--broadcast --account "${TBD_ACCOUNT:?Foundry keystore name}")
    if [[ "$mode" == resume ]]; then opts+=(--resume);fi
  fi
  forge script script/DeployTBDRehearsal.s.sol --rpc-url "$ETH_RPC_URL" --sender "$TBD_SENDER" --slow "${opts[@]}"
  if [[ "$mode" == plan ]];then exit;fi
fi
# Resolve mined CREATE receipts, never rely on a predicted address or dry run.
data=$(node <<'JS'
const r=require("./broadcast/DeployTBDRehearsal.s.sol/11155111/run-latest.json")
if (Number(r.chain)!==11155111||r.receipts.length!==15||r.receipts.some(x=>Number(x.status)!==1)) throw Error("Incomplete deployment")
const receipt=name=>{
  const tx=r.transactions.find(x=>x.contractName===name)
  const found=r.receipts.find(x=>x.transactionHash===tx.hash)
  if(!found.contractAddress || found.contractAddress.toLowerCase()!==tx.contractAddress.toLowerCase()) throw Error(name)
  return found
}
const f=receipt("TBDFactory")
console.log(f.contractAddress,receipt("TBDMountRenderer").contractAddress,Number(f.blockNumber))
JS
)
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
echo "Verified paused factory $factory. Public settings saved in $config"
