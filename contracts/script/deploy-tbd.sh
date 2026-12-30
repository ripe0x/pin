#!/usr/bin/env bash
# One deploy path for the TBD factory: anvil, sepolia, mainnet. Deploys the
# token implementation, the stock renderer implementation and the factory
# through script/DeployTBDFactory.s.sol, then writes the deploy record from
# on-chain receipts. Projects are created afterwards with DeployTBD.s.sol.
#
# Usage:
#   script/deploy-tbd.sh <anvil|sepolia|mainnet> [--resume]
#
# The chain, RPC, wallet mode and deployer come from script/env/<name>.env,
# the same files script/deploy.sh uses. The factory settings come from
# script/env/tbd.env. No secrets live in either.
#
# Overrides:
#   RPC_URL               overrides the env file's default RPC endpoint.
#   VERIFY                0 or 1, overrides the env file. Never on mainnet.
#   DEPLOYER_ACCOUNT      keystore account name (~/.foundry/keystores/<name>).
#                         Required when WALLET_MODE=keystore.
#   DEPLOYER_PASSWORD_FILE  path to the keystore password (chmod 600),
#                         instead of an interactive prompt.
#   ETHERSCAN_API_KEY     required when VERIFY=1 and DRY_RUN is not set.
#   DRY_RUN=1             simulate only. No wallet, no broadcast, no record.
#   GAS_ESTIMATE_MULTIPLIER  percent passed to forge --gas-estimate-multiplier.
#                         Left unset, the script measures it: it asks the
#                         node what creating the token implementation costs
#                         and compares that with forge's local run. Sepolia
#                         has charged about 1,530 gas per byte of contract
#                         code since Glamsterdam (EIP-8037, 2026-10-06),
#                         where forge's local run may still count 200.
#   TBD_FACTORY_OWNER, TBD_FEE_RECIPIENT, TBD_FEE_BPS, TBD_EXIT_GRACE
#                         override script/env/tbd.env. Refused on mainnet.
#   TBD_MAINNET_ACK       a real mainnet broadcast needs this set to
#                         "rehearsed and reviewed".
#   --resume              reconcile receipts, then resume only a matching
#                         partial run or just record a completed one.
#
# --slow is always passed: the deployer is an EIP-7702 delegated account and
# accepts only one in-flight transaction.
#
# The record (deployments.<name>.json) is written by this wrapper, never by
# the forge script. It takes only the creation tx hashes from the broadcast
# file, re-fetches every receipt from the chain, requires exactly the three
# expected contracts from one signer, re-reads every factory setting, and
# only then merges the addresses, first deploy block and tx hashes into the
# record. A simulation has no receipts, so it can never produce a record.
set -euo pipefail

for tool in forge cast jq python3 git; do
  command -v "$tool" >/dev/null || { echo "refusing: $tool is not on PATH" >&2; exit 1; }
done

ENV_NAME="${1:-}"
case "$ENV_NAME" in
  anvil | sepolia | mainnet) ;;
  *)
    echo "usage: script/deploy-tbd.sh <anvil|sepolia|mainnet> [--resume]" >&2
    exit 1
    ;;
esac
RESUME_FLAG=0
if [ "$#" = 2 ] && [ "$2" = "--resume" ]; then
  RESUME_FLAG=1
elif [ "$#" != 1 ]; then
  echo "refusing unexpected deployment arguments" >&2
  exit 1
fi

cd "$(dirname "$0")/.."
ENV_FILE="script/env/${ENV_NAME}.env"
TBD_ENV_FILE="script/env/tbd.env"
[ -f "$ENV_FILE" ] || { echo "missing $ENV_FILE" >&2; exit 1; }
[ -f "$TBD_ENV_FILE" ] || { echo "missing $TBD_ENV_FILE" >&2; exit 1; }

DRY_RUN="${DRY_RUN:-0}"
# Caller-exported values win over the files; snapshot before sourcing.
RPC_URL_OVERRIDE="${RPC_URL:-}"
VERIFY_OVERRIDE="${VERIFY:-}"
OWNER_OVERRIDE="${TBD_FACTORY_OWNER:-}"
FEE_TO_OVERRIDE="${TBD_FEE_RECIPIENT:-}"
FEE_BPS_OVERRIDE="${TBD_FEE_BPS:-}"
GRACE_OVERRIDE="${TBD_EXIT_GRACE:-}"

set -a
# shellcheck source=/dev/null
source "$ENV_FILE"
# shellcheck source=/dev/null
source "$TBD_ENV_FILE"
set +a
export FOUNDRY_PROFILE

lower() { printf '%s' "$1" | tr '[:upper:]' '[:lower:]'; }

if [ "$ENV_NAME" = "mainnet" ]; then
  [ -z "$VERIFY_OVERRIDE$OWNER_OVERRIDE$FEE_TO_OVERRIDE$FEE_BPS_OVERRIDE$GRACE_OVERRIDE" ] ||
    { echo "refusing: mainnet takes its settings from $TBD_ENV_FILE and $ENV_FILE only" >&2; exit 1; }
else
  [ -z "$VERIFY_OVERRIDE" ] || VERIFY="$VERIFY_OVERRIDE"
  [ -z "$OWNER_OVERRIDE" ] || TBD_FACTORY_OWNER="$OWNER_OVERRIDE"
  [ -z "$FEE_TO_OVERRIDE" ] || TBD_FEE_RECIPIENT="$FEE_TO_OVERRIDE"
  [ -z "$FEE_BPS_OVERRIDE" ] || TBD_FEE_BPS="$FEE_BPS_OVERRIDE"
  [ -z "$GRACE_OVERRIDE" ] || TBD_EXIT_GRACE="$GRACE_OVERRIDE"
  # A local chain has no ripe0x: the local deployer owns the factory.
  if [ "$ENV_NAME" = "anvil" ] && [ -z "$OWNER_OVERRIDE" ]; then TBD_FACTORY_OWNER="$DEPLOYER"; fi
fi
[ -z "$RPC_URL_OVERRIDE" ] || RPC_URL="$RPC_URL_OVERRIDE"
export TBD_FACTORY_OWNER TBD_FEE_RECIPIENT TBD_FEE_BPS TBD_EXIT_GRACE

[ -n "${RPC_URL:-}" ] || { echo "refusing: no RPC_URL configured for $ENV_NAME" >&2; exit 1; }
[ -n "${CHAIN_ID:-}" ] || { echo "refusing: $ENV_FILE has no CHAIN_ID set" >&2; exit 1; }

case "$ENV_NAME" in
  mainnet) RECORD_FILE="deployments.mainnet.json" ;;
  sepolia) RECORD_FILE="deployments.sepolia.json" ;;
  anvil) RECORD_FILE="deployments.anvil.json" ;;
esac

echo "== deploy-tbd.sh $ENV_NAME =="
export CHAIN_ID DEPLOYER RPC_URL
echo "  dry run        $DRY_RUN"
echo "  resume         $RESUME_FLAG"
echo "  factory owner  $TBD_FACTORY_OWNER"
echo "  fee recipient  $TBD_FEE_RECIPIENT"
echo "  fee            $TBD_FEE_BPS bps"
echo "  exit grace     $TBD_EXIT_GRACE seconds"

# --- guards ---------------------------------------------------------------

ACTUAL_CHAIN_ID="$(cast chain-id --rpc-url "$RPC_URL")"
[ "$ACTUAL_CHAIN_ID" = "$CHAIN_ID" ] ||
  { echo "refusing: RPC reports chain id $ACTUAL_CHAIN_ID, expected $CHAIN_ID" >&2; exit 1; }
echo "  ok: chain id $ACTUAL_CHAIN_ID"

CHECK_WRITTEN_RECORD=0
if [ "${REQUIRE_MAIN_BRANCH:-0}" = "1" ]; then
  # A real broadcast refuses on any failure here. Under DRY_RUN=1 the same
  # checks run, but a failure only warns: nothing is broadcast.
  git_guard_fail() {
    if [ "$DRY_RUN" = "1" ]; then
      echo "  warn: a real broadcast would refuse: $1" >&2
    else
      echo "refusing: $1" >&2
      exit 1
    fi
  }
  DEPLOY_BRANCH="$(git branch --show-current)"
  [ "$DEPLOY_BRANCH" = "main" ] || git_guard_fail "deployments must run from main (currently on $DEPLOY_BRANCH)"
  git fetch --quiet origin main
  [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] ||
    git_guard_fail "local main is not the fetched origin/main commit"
  git diff --no-relative --cached --quiet || git_guard_fail "staged changes exist"
  UNTRACKED="$(git ls-files --others --exclude-standard -- :/)"
  [ -z "$UNTRACKED" ] || git_guard_fail "untracked files exist; deployment commit is not exact"
  if ! git diff --no-relative --quiet; then
    # A crash after record replacement can leave one unstaged file. Only a
    # fully mined run may reconcile it, without signing or rewriting it.
    CHANGED="$(git diff --no-relative --name-only)"
    SUMMARY="$(git diff --no-relative --summary)"
    if [ "$RESUME_FLAG" = 1 ] && [ "$CHANGED" = "$(git rev-parse --show-prefix)$RECORD_FILE" ] &&
       [ -z "$SUMMARY" ] && [ -f "$RECORD_FILE" ] && [ ! -L "$RECORD_FILE" ]; then
      CHECK_WRITTEN_RECORD=1
      echo "  note: only record reconciliation is allowed"
    else
      git_guard_fail "tracked files are dirty; deployment commit is not exact"
    fi
  elif [ "$DRY_RUN" != "1" ]; then
    echo "  ok: clean, exact, fetched main"
  fi
fi

if [ "$ENV_NAME" = "mainnet" ] && [ "$DRY_RUN" != "1" ]; then
  [ "${TBD_MAINNET_ACK:-}" = "rehearsed and reviewed" ] || {
    echo "refusing: mainnet comes after the Sepolia rehearsal and an independent review." >&2
    echo "          Set TBD_MAINNET_ACK=\"rehearsed and reviewed\" once both are done." >&2
    exit 1
  }
fi

if [ "$VERIFY" = "1" ] && [ "$DRY_RUN" != "1" ]; then
  : "${ETHERSCAN_API_KEY:?VERIFY=1 for $ENV_NAME requires ETHERSCAN_API_KEY}"
  echo "  ok: ETHERSCAN_API_KEY set"
fi

# --- run ------------------------------------------------------------------

if [ "$DRY_RUN" = "1" ]; then
  echo "DRY_RUN=1: simulating only, nothing will be broadcast or written"
  if [ -n "${DEPLOYER:-}" ]; then
    forge script script/DeployTBDFactory.s.sol --rpc-url "$RPC_URL" --sender "$DEPLOYER"
  else
    forge script script/DeployTBDFactory.s.sol --rpc-url "$RPC_URL"
  fi
  echo "dry run complete for $ENV_NAME"
  exit 0
fi

FORGE_ARGS=(script script/DeployTBDFactory.s.sol --rpc-url "$RPC_URL" --broadcast --slow)
case "$WALLET_MODE" in
  keystore)
    : "${DEPLOYER_ACCOUNT:?WALLET_MODE=keystore requires DEPLOYER_ACCOUNT}"
    FORGE_ARGS+=(--account "$DEPLOYER_ACCOUNT")
    if [ -n "${DEPLOYER_PASSWORD_FILE:-}" ]; then
      [ -r "$DEPLOYER_PASSWORD_FILE" ] || { echo "refusing: DEPLOYER_PASSWORD_FILE is not readable" >&2; exit 1; }
      FORGE_ARGS+=(--password-file "$DEPLOYER_PASSWORD_FILE")
    fi
    [ -z "${DEPLOYER:-}" ] || FORGE_ARGS+=(--sender "$DEPLOYER")
    ;;
  anvil)
    FORGE_ARGS+=(--unlocked --sender "$DEPLOYER")
    ;;
  *)
    echo "refusing: unknown WALLET_MODE=$WALLET_MODE in $ENV_FILE" >&2
    exit 1
    ;;
esac
if [ -n "${DEPLOYER:-}" ]; then
  case "$(cast code "$DEPLOYER" --rpc-url "$RPC_URL")" in
    0xef0100*) echo "  note: $DEPLOYER is EIP-7702 delegated; broadcasting one transaction at a time" ;;
  esac
fi
# Gas limits. forge sets them from its own local run. Where the chain
# prices contract creation differently, that run is too low and every
# creation would run out of gas. So ask the node for the real number on the
# largest contract and scale every limit by the same factor, with a quarter
# of headroom. On a chain forge prices correctly this comes out at forge's
# own default.
JOURNAL="broadcast/DeployTBDFactory.s.sol/$CHAIN_ID/tbd-in-flight.json"
if [ "$RESUME_FLAG" = 0 ]; then
  [ ! -e "$JOURNAL" ] || { echo "unresolved deployment, reconcile with --resume" >&2; exit 1; }
  DRY_FILE="broadcast/DeployTBDFactory.s.sol/${CHAIN_ID}/dry-run/run-latest.json"
  forge script script/DeployTBDFactory.s.sol --rpc-url "$RPC_URL" --sender "$DEPLOYER" >/dev/null
  # Estimate the exact simulated creation. A second build via forge inspect
  # can replace the artifacts between simulation and broadcast.
  if [ -n "${GAS_ESTIMATE_MULTIPLIER:-}" ]; then
    [[ "$GAS_ESTIMATE_MULTIPLIER" =~ ^[1-9][0-9]*$ ]] || { echo "invalid gas multiplier" >&2; exit 1; }
    echo "  gas: using supplied multiplier"
  elif [ -f "$DRY_FILE" ] &&
    CREATION="$(jq -er '.transactions[0] | select(.contractName == "TBD" and .transactionType == "CREATE") | .transaction.input' "$DRY_FILE")" &&
    NODE_GAS="$(cast estimate --rpc-url "$RPC_URL" --from "$DEPLOYER" --create "$CREATION" 2>/dev/null)"; then
    LOCAL_GAS="$(cast to-dec "$(jq -r '.transactions[0].transaction.gas' "$DRY_FILE")")"
    GAS_ESTIMATE_MULTIPLIER="$(((NODE_GAS * 125 * 130 + LOCAL_GAS * 100 - 1) / (LOCAL_GAS * 100)))"
    [ "$GAS_ESTIMATE_MULTIPLIER" -ge 130 ] || GAS_ESTIMATE_MULTIPLIER=130
    echo "  gas: the node asks $NODE_GAS for the token implementation; gas estimate multiplier $GAS_ESTIMATE_MULTIPLIER%"
  else
    echo "refusing: creation gas measurement failed" >&2
    exit 1
  fi
fi
[ -z "${GAS_ESTIMATE_MULTIPLIER:-}" ] || FORGE_ARGS+=(--gas-estimate-multiplier "$GAS_ESTIMATE_MULTIPLIER")
if [ "$RESUME_FLAG" = 1 ]; then
  [ -f "$JOURNAL" ] || { echo "refusing: no in-flight deployment to reconcile" >&2; exit 1; }
  ACTION="$(python3 script/tbd-receipts.py resume)"
  FORGE_ARGS+=(--resume)
else
  export GAS_ESTIMATE_MULTIPLIER
  python3 script/tbd-receipts.py begin
  ACTION=deploy
fi
# forge reads ETHERSCAN_API_KEY from the environment; the key stays out of argv.
[ "$VERIFY" != "1" ] || FORGE_ARGS+=(--verify)
if [ "$ACTION" = record ]; then
  echo "  all three creations already mined, rechecking without broadcasting"
  if [ "$VERIFY" = 1 ]; then
    echo "  note: explorer verification outstanding after recovery. Verify all three contracts separately." >&2
  fi
else
  [ "$CHECK_WRITTEN_RECORD" = 0 ] || { echo "refusing to broadcast with a modified record" >&2; exit 1; }
  forge "${FORGE_ARGS[@]}"
  if [ "$ENV_NAME" = anvil ] && [ "${TBD_REHEARSAL_STOP_FACTORY:-}" = 1 ]; then
    echo "  note: stopped before recording"
    exit 9
  fi
fi
echo "  gas: gas estimate multiplier $(jq -er .multiplier "$JOURNAL")%"
python3 script/tbd-receipts.py verify >/dev/null
echo "  ok: all three deployed runtimes match the build"

# --- record, from on-chain receipts ---------------------------------------

BROADCAST_FILE="broadcast/DeployTBDFactory.s.sol/${CHAIN_ID}/run-latest.json"
[ -f "$BROADCAST_FILE" ] || { echo "no broadcast file at $BROADCAST_FILE" >&2; exit 1; }
refuse() { echo "refusing to record: $1" >&2; exit 1; }
call() { cast call "$1" "$2" --rpc-url "$RPC_URL"; }
expect() { [ "$(lower "$2")" = "$(lower "$3")" ] || refuse "$1 is $2, expected $3"; }

# Only the contract name and tx hash come from the broadcast file. The
# address, status, block and sender all come from a fresh receipt.
CREATES="$(jq -r '.transactions[] | select(.transactionType == "CREATE") | [.contractName, .hash] | @tsv' "$BROADCAST_FILE")"
[ "$(printf '%s\n' "$CREATES" | grep -c .)" = "3" ] || refuse "expected exactly 3 CREATE transactions in $BROADCAST_FILE"

SIGNER=""
FIRST_BLOCK=""
IMPL=""
RIMPL=""
FACTORY=""
IMPL_TX=""
RIMPL_TX=""
FACTORY_TX=""
INDEX=0
while IFS="$(printf '\t')" read -r name tx; do
  case "$INDEX:$name" in
    0:TBD | 1:TBDRenderer | 2:TBDFactory) ;;
    *) refuse "CREATE $INDEX is $name, expected TBD, TBDRenderer, TBDFactory in that order" ;;
  esac
  printf '%s' "$tx" | grep -qE '^0x[0-9a-fA-F]{64}$' || refuse "malformed tx hash $tx for $name"
  receipt="$(cast receipt "$tx" --json --rpc-url "$RPC_URL")" || refuse "no on-chain receipt for $name tx $tx"
  status="$(printf '%s\n' "$receipt" | jq -r '.status')"
  [ "$status" = "0x1" ] || [ "$status" = "1" ] || refuse "$name creation tx $tx has status $status"
  addr="$(printf '%s\n' "$receipt" | jq -r '.contractAddress // empty')"
  [ -n "$addr" ] || refuse "$name tx $tx created no contract"
  addr="$(cast to-check-sum-address "$addr")"
  from="$(cast to-check-sum-address "$(printf '%s\n' "$receipt" | jq -r '.from')")"
  [ -n "$SIGNER" ] || SIGNER="$from"
  [ "$from" = "$SIGNER" ] || refuse "$name was deployed by $from, the rest by $SIGNER"
  code="$(cast code "$addr" --rpc-url "$RPC_URL")"
  [ -n "$code" ] && [ "$code" != "0x" ] || refuse "$name at $addr has no code on chain"
  block="$(cast to-dec "$(printf '%s\n' "$receipt" | jq -r '.blockNumber')")"
  if [ -z "$FIRST_BLOCK" ] || [ "$block" -lt "$FIRST_BLOCK" ]; then FIRST_BLOCK="$block"; fi
  case "$name" in
    TBD) IMPL="$addr"; IMPL_TX="$tx" ;;
    TBDRenderer) RIMPL="$addr"; RIMPL_TX="$tx" ;;
    TBDFactory) FACTORY="$addr"; FACTORY_TX="$tx" ;;
  esac
  INDEX=$((INDEX + 1))
done <<CREATES_END
$CREATES
CREATES_END

# A --resume does not run the Solidity script's own checks again, so every
# setting is read back here before anything is written.
[ -z "${DEPLOYER:-}" ] || expect "signer" "$SIGNER" "$DEPLOYER"
expect "factory.owner()" "$(call "$FACTORY" 'owner()(address)')" "$TBD_FACTORY_OWNER"
expect "factory.implementation()" "$(call "$FACTORY" 'implementation()(address)')" "$IMPL"
expect "factory.rendererImplementation()" "$(call "$FACTORY" 'rendererImplementation()(address)')" "$RIMPL"
expect "factory.feeRecipient()" "$(call "$FACTORY" 'feeRecipient()(address)')" "$TBD_FEE_RECIPIENT"
expect "factory.feeBps()" "$(call "$FACTORY" 'feeBps()(uint16)')" "$TBD_FEE_BPS"
expect "factory.exitGrace()" "$(call "$FACTORY" 'exitGrace()(uint64)' | cut -d ' ' -f 1)" "$TBD_EXIT_GRACE"
expect "factory.paused()" "$(call "$FACTORY" 'paused()(bool)')" true
echo "  ok: creation paused until the factory owner calls setPaused(false)"
expect "factory.isProject(implementation)" "$(cast call "$FACTORY" 'isProject(address)(bool)' "$IMPL" --rpc-url "$RPC_URL")" false
echo "  ok: on-chain settings match the deploy config (signer $SIGNER)"

# Reconstruct from the committed pre-deployment record on a strict checkout.
# Keep temporary output in the ignored journal directory, including on a crash.
record_input() {
  if [ "${REQUIRE_MAIN_BRANCH:-0}" = 1 ]; then
    git show "HEAD:./$RECORD_FILE"
  elif [ -f "$RECORD_FILE" ]; then
    cat "$RECORD_FILE"
  else
    echo '{}'
  fi
}
TMP_RECORD="$(mktemp "$JOURNAL.record.XXXXXX")"
trap 'rm -f "$TMP_RECORD"' EXIT
record_input | jq -e --arg chainId "$CHAIN_ID" --arg block "$FIRST_BLOCK" \
  --arg impl "$IMPL" --arg rimpl "$RIMPL" --arg factory "$FACTORY" \
  --arg implTx "$IMPL_TX" --arg rimplTx "$RIMPL_TX" --arg factoryTx "$FACTORY_TX" \
  '.chainId = ($chainId | tonumber)
   | .tbdImplementation = $impl
   | .tbdRendererImplementation = $rimpl
   | .tbdFactory = $factory
   | .tbdFactoryDeployBlock = ($block | tonumber)
   | .txHashes = ((.txHashes // {}) + {tbdImplementation: $implTx, tbdRendererImplementation: $rimplTx, tbdFactory: $factoryTx})' \
  >"$TMP_RECORD"
if [ "$CHECK_WRITTEN_RECORD" = 1 ]; then
  cmp -s "$TMP_RECORD" "$RECORD_FILE" || refuse "modified record differs from verified receipts and committed data"
  echo "  ok: already written record matches exactly"
else
  mv "$TMP_RECORD" "$RECORD_FILE"
fi
if [ "$ENV_NAME" = anvil ] && [ "${TBD_REHEARSAL_STOP_AFTER_RECORD:-}" = 1 ]; then
  echo "  note: stopped after recording"
  exit 9
fi
echo "  ok: recorded 3 contracts from receipts, first block $FIRST_BLOCK"
echo "  TBD implementation          $IMPL"
echo "  TBDRenderer implementation  $RIMPL"
echo "  TBDFactory                  $FACTORY"
case "$ENV_NAME" in
  mainnet) echo "  explorer  https://evm.now/address/${FACTORY}?chainId=1" ;;
  sepolia) echo "  explorer  https://sepolia.etherscan.io/address/${FACTORY}" ;;
  anvil) : ;;
esac
mv "$JOURNAL" "${JOURNAL%.json}-$FACTORY.json"
echo "deploy complete for $ENV_NAME: $RECORD_FILE"
