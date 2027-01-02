#!/usr/bin/env bash
# Rehearse the mainnet Empty Mount on a private Anvil fork of mainnet: refuse an
# underfunded deployer, interrupt the signed batch and resume it, point the real
# factory at the new renderer, then create, configure, activate and mint a
# project and compare its token image with the web preview fixture.
# Reads mainnet state through the fork only. Nothing is sent to mainnet.
set -euo pipefail
cd "$(dirname "$0")/../.."
export PATH=$HOME/.foundry/bin:$PATH
upstream=${FORK_URL:-https://mainnet.gateway.tenderly.co}
block=${FORK_BLOCK:-$(cast block-number --rpc-url "$upstream")}
export RPC_URL=http://127.0.0.1:18546 ETH_RPC_URL=http://127.0.0.1:18546
rm -rf broadcast/fork
trap 'kill "${av:-}" 2>/dev/null || true' EXIT
anvil --fork-url "$upstream" --fork-block-number "$block" --port 18546 --block-time 2 --silent &
av=$!
sleep 3
kill -0 "$av"
[[ $(cast chain-id) == 1 ]]
echo "fork of mainnet block $block"

deployer=0xCB43078C32423F5348Cab5885911C3B5faE217F9
factory=$(jq -er .tbdFactory deployments.mainnet.json)
before=$(git hash-object deployments.mainnet.json)

echo "== the real balance must cover the batch, or plan refuses"
cast rpc anvil_setBalance "$deployer" 0x2386f26fc10000 >/dev/null  # 0.01 ETH
if bash script/tbd-mount.sh plan; then echo "plan accepted an underfunded deployer"; exit 1; fi
cast rpc anvil_setBalance "$deployer" 0x16345785d8a0000 >/dev/null  # 0.1 ETH
bash script/tbd-mount.sh plan

echo "== interrupt the signed batch after five creations, then resume"
first=$(cast nonce "$deployer")
bash script/tbd-mount.sh deploy &
wrapper=$!
until (( $(cast nonce "$deployer") >= first + 5 )); do
  kill -0 "$wrapper" 2>/dev/null || { echo "deploy ended before the interruption"; exit 1; }
  sleep 0.2
done
pkill -P "$wrapper" forge
wait "$wrapper" && { echo "deploy survived the interruption"; exit 1; }
sleep 5
echo "interrupted at nonce $(( $(cast nonce "$deployer") - first )) of 14"
if bash script/tbd-mount.sh deploy; then echo "deploy restarted over an open journal"; exit 1; fi
bash script/tbd-mount.sh resume
(( $(cast nonce "$deployer") == first + 14 ))
[[ $(git hash-object deployments.mainnet.json) == "$before" ]]

echo "== point the factory, idempotently"
bash script/tbd-mount.sh point
bash script/tbd-mount.sh point
bash script/tbd-mount.sh status
renderer=$(cast call "$factory" 'rendererImplementation()(address)')

echo "== a project through the real factory renders the preview fixture"
artist=$(cast rpc eth_accounts | node -pe 'JSON.parse(require("fs").readFileSync(0))[0]')
cast rpc anvil_impersonateAccount "$deployer" >/dev/null
cast send --unlocked --from "$deployer" "$factory" 'setPaused(bool)' false >/dev/null
out=$(TBD_FACTORY=$factory TBD_NAME=Intervals TBD_SYMBOL=TBD TBD_ARTIST=$artist \
  TBD_EARLY_PRICE=1000000000000000 TBD_MIN_PUBLIC_PRICE=1000000000000000 TBD_MIN_COPIES=2 \
  TBD_WINDOW_LENGTH=86400 TBD_STREAM_LENGTH=604800 TBD_ADVANCE_BPS=4000 \
  FOUNDRY_BROADCAST=broadcast/fork forge script script/DeployTBD.s.sol --rpc-url "$RPC_URL" \
  --sender "$artist" --unlocked --broadcast --slow)
token=$(awk '/^ *TBD:/{print $NF}' <<<"$out" | tail -1)
clone=$(awk '/^ *TBDRenderer:/{print $NF}' <<<"$out" | tail -1)
[[ $(cast code "$clone" | tr A-F a-f) == 0x363d3d373d3d3d363d73$(echo "${renderer:2}" | tr A-F a-f)5af43d82803e903d91602b57fd5bf3 ]]
cast send --unlocked --from "$artist" "$clone" 'setMount(string,uint32)' ripe 32 >/dev/null
cast send --unlocked --from "$artist" "$token" 'activate(address)' "$artist" >/dev/null
cast send --unlocked --from "$artist" "$token" 'mint(uint256)' 3 --value 3000000000000000 >/dev/null
for id in 3 contract; do
  if [[ $id == contract ]]; then uri=$(cast call "$token" 'contractURI()(string)'); else uri=$(cast call "$token" 'tokenURI(uint256)(string)' "$id"); fi
  python3 - "$id" "$uri" <<'PY'
import base64, hashlib, json, sys
uri = json.loads(sys.argv[2])
meta = json.loads(base64.b64decode(uri.split(",", 1)[1]))
image = meta.get("image", "")
assert image.startswith("data:image/svg+xml;base64,"), "no generated image"
digest = hashlib.sha256(base64.b64decode(image.split(",", 1)[1])).hexdigest()
print(sys.argv[1], meta["name"], digest)
if sys.argv[1] == "3":
    assert digest == "d3876bf8e4e0e47712d28156ac7575d8e566b77b4d4215245b956e09f465c7a6", "token image differs from the fixture"
PY
done
[[ $(git hash-object deployments.mainnet.json) == "$before" ]]
echo "Mainnet fork rehearsal passed at block $block: $(cast call "$factory" 'projectCount()(uint256)') project on the pointed factory"
