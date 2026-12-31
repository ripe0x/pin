#!/usr/bin/env bash
# One-prompt regression test using a disposable keystore, isolated config and local Anvil.
# Requires Python pexpect. Run with the normal contract build dependencies installed.
set -euo pipefail
cd "$(dirname "$0")/../../.."
unset DEPLOYER_ACCOUNT DEPLOYER_PASSWORD_FILE DRY_RUN GAS_ESTIMATE_MULTIPLIER
tmp=$(mktemp -d)
export HOME=$tmp
mkdir -p "$tmp/.foundry/keystores" "$tmp/contracts"
cp -r contracts/{script,foundry.toml,src,mount,deployments.sepolia.json} "$tmp/contracts/"
ln -s "$PWD/contracts/lib" "$tmp/contracts/lib"
cd "$tmp/contracts"
export ETH_RPC_URL=http://127.0.0.1:18629 RPC_URL=http://127.0.0.1:18629
anvil --chain-id 11155111 --port 18629 --silent &
av=$!
trap 'kill "$av" 2>/dev/null || true; rm -rf "$tmp"' EXIT
cast wallet new "$tmp/.foundry/keystores" ripe0x --unsafe-password disposable >/dev/null
sender=$(cast wallet address --account ripe0x --password disposable)
sed -i.bak "s/^DEPLOYER=.*/DEPLOYER=$sender/" script/env/sepolia.env
sed -i.bak "s/^TBD_FACTORY_OWNER=.*/TBD_FACTORY_OWNER=$sender/" script/env/tbd.env
git init -q;git -c user.email=test@example.org -c user.name=test commit -qm testing --allow-empty
sleep 1
kill -0 "$av"
cast rpc anvil_setBalance "$sender" 0x3635c9adc5dea00000
cast rpc anvil_setCode "$(jq -r .tbdImplementation deployments.sepolia.json)" 0x00
cast rpc anvil_setCode "$(jq -r .tbdFactory deployments.sepolia.json)" 0x73$(jq -r .tbdImplementation deployments.sepolia.json|cut -c3-)60005260206000f3
python3 - <<'PY'
import pexpect,sys
p=pexpect.spawn("bash",["script/tbd-fast.sh","deploy"],encoding='utf8',timeout=300)
p.logfile_read=sys.stdout
n=0
while p.expect(['(?i)password:',pexpect.EOF])==0:
 n+=1
 if n>1: raise RuntimeError('Extra password prompt')
 print('TEST UNLOCK',n)
 p.sendline("disposable")
p.close()
assert p.exitstatus==0 and n==1,(p.exitstatus,n)
PY
bash script/tbd-fast.sh status
test -s ../.env.tbd-rehearsal
