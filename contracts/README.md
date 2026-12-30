# Sovereign Auction House Contracts

ETH-only reserve auctions for ERC721 tokens. Per-owner EIP-1167 minimal-proxy
clones deployed via `SovereignAuctionHouseFactory` — every seller (artist or
collector) deploys and runs their own auction house. Adapted from Zora's
AuctionHouse, ported to Solidity 0.8 and restructured for fully immutable
deployment: no admin keys, no upgrade path, no protocol-level setters.
Ownership of each house is locked at deploy (transferOwnership /
renounceOwnership revert). To change the implementation, fee, or recipient,
deploy a new factory.

## Deployed on Ethereum mainnet

Canonical shared singletons and clone implementations. The machine-readable
source of truth is [`deployments.mainnet.json`](./deployments.mainnet.json);
the docs reference tables resolve from it. Deployed 2026-07-22 from commit
`fa5af29`; source verified against these addresses with `forge verify-bytecode`
(full creation + runtime match). Per-owner collections and auction houses are
EIP-1167 clones and are not listed here.

| Contract | Address |
| --- | --- |
| SurfaceFactory | [`0xdB81d3F33EF3D84685486916E0d372E247558094`](https://evm.now/address/0xdB81d3F33EF3D84685486916E0d372E247558094?chainId=1) |
| Surface (sequential implementation) | [`0xd0cC38cB3BD18FbdAD278f14AD1f40E513f846Ef`](https://evm.now/address/0xd0cC38cB3BD18FbdAD278f14AD1f40E513f846Ef?chainId=1) |
| PooledSurface (pooled implementation) | [`0xd2e3Ac74DbF40c454a4211db5CF137c7355421eA`](https://evm.now/address/0xd2e3Ac74DbF40c454a4211db5CF137c7355421eA?chainId=1) |
| FixedPriceMinter (minter implementation) | [`0x50941e5fd0B177826AB86419502b221049821Ba3`](https://evm.now/address/0x50941e5fd0B177826AB86419502b221049821Ba3?chainId=1) |
| Catalog | [`0x467a9c39e03C595EC3075D856f19C7386b6b915d`](https://evm.now/address/0x467a9c39e03C595EC3075D856f19C7386b6b915d?chainId=1) |
| SovereignAuctionHouseFactory | [`0xaE712abcA452901A74D1FBC0c3919F2cc060EF9f`](https://evm.now/address/0xaE712abcA452901A74D1FBC0c3919F2cc060EF9f?chainId=1) |
| SovereignAuctionHouse (implementation) | [`0xC70D8a99b915BeDA52C5A952E29FFE152CbfCB34`](https://evm.now/address/0xC70D8a99b915BeDA52C5A952E29FFE152CbfCB34?chainId=1) |
| SovereignAuctionHouseV2Factory | [`0x77aB853543286C9Cdd7dd6c01222A7cC4Ac93d63`](https://evm.now/address/0x77aB853543286C9Cdd7dd6c01222A7cC4Ac93d63?chainId=1) |
| SovereignAuctionHouseV2 (implementation) | [`0x88b48793f38EF7370F2e7BC12E2f73DC565C117F`](https://evm.now/address/0x88b48793f38EF7370F2e7BC12E2f73DC565C117F?chainId=1) |

The Auction House V2 pair deployed 2026-09-02 from commit `49a5a696`
(`DeployAuctionV2.s.sol`, 0 bps fee, zero fee recipient): implementation at
block 25901755 (tx `0x2c538141…6ddd`), factory at block 25901772 (tx
`0x5202cc23…52cb`). Both sources are verified on Etherscan under the default
profile. The v1 factory and implementation stay live for existing houses; V2
houses settle with escrow-and-wait (seller paid only after verified delivery).
The drift guard is `test/AuctionV2MainnetDeployment.t.sol`.

Reproduce the deployed bytecode with the default profile (solc 0.8.24,
optimizer runs 200, no via-ir). The 2026-07-22 deploy (commit `fa5af29`) built
under that profile: its `foundry.toml` set no `evm_version` and no `via_ir`, so
a plain `forge build` byte-matches mainnet:

```bash
forge verify-bytecode \
  0xdB81d3F33EF3D84685486916E0d372E247558094 SurfaceFactory \
  --rpc-url "$MAINNET_RPC_URL" --etherscan-api-key "$ETHERSCAN_API_KEY"
```

The runtime bytecode of Surface, PooledSurface, and FixedPriceMinter matches
exactly under the default profile except the trailing 53-byte CBOR metadata
hash (`forge verify-bytecode` ignores it); SurfaceFactory additionally differs
in its baked-in immutable constructor args. Do not enable via-ir to reproduce
the deploy: the via-ir build is ~1300 bytes smaller per contract and does not
match.

## Setup

```bash
cd contracts
forge install OpenZeppelin/openzeppelin-contracts --no-git
forge install OpenZeppelin/openzeppelin-contracts-upgradeable --no-git
forge install foundry-rs/forge-std --no-git
forge build
```

## Test

```bash
# Unit tests (67 tests)
forge test --no-match-contract Fork

# Full suite including the mainnet-fork test
export MAINNET_RPC_URL="https://eth-mainnet.g.alchemy.com/v2/<YOUR_KEY>"
forge test --fork-url "$MAINNET_RPC_URL"
```

Layout:

- `test/SovereignAuctionHouse.t.sol` — unit tests (create/bid/settle/cancel/
  reserve-edit/extension/refund-fallback/escrow-check/ownership-lock/
  duplicate-listing/zero-bid)
- `test/SovereignAuctionHouseFork.t.sol` — full flow against a real mainnet
  ERC721 (BAYC) on a forked chain

## Deploy

Always pass `--slow` on a multi-transaction broadcast. The mainnet deployer
key is an EIP-7702 delegated account, and nodes allow a delegated account only
one in-flight transaction with no nonce gaps (`gapped-nonce tx from delegated
accounts`). Without `--slow` a two-contract script lands the first transaction
and rejects the rest. A run that failed midway resumes with `--resume --slow`,
which sends only the unsent transactions; confirm the deployer nonce has not
moved first.

Required env vars:

| Var | Purpose |
|---|---|
| `PND_FEE_RECIPIENT` | Treasury that receives protocol fees. Use `0x0` only when fee bps is `0` (the constructor enforces that pairing). Locked forever once deployed. |
| `PND_PROTOCOL_FEE_BPS` | Optional. Protocol fee bps. Default `0`. Capped at `500` (5%). Locked forever once deployed. |
| `MAINNET_RPC_URL` | RPC endpoint. |
| `DEPLOYER_PK` | Deployer private key (or use `--account <keystore>` instead). |
| `ETHERSCAN_API_KEY` | For verification. Also resolved from `[etherscan]` block in `foundry.toml`. |

```bash
forge script script/Deploy.s.sol \
  --rpc-url $MAINNET_RPC_URL \
  --private-key $DEPLOYER_PK \
  --broadcast --slow \
  --verify \
  --etherscan-api-key $ETHERSCAN_API_KEY
```

The script asserts post-deploy that `factory.implementation()`,
`factory.defaultFeeRecipient()`, and `factory.defaultProtocolFeeBps()` match
the constructor inputs. Any mismatch reverts the run loud rather than
silently producing a half-broken factory.

After deploy, paste the factory address into
[`packages/addresses/src/index.ts`](../packages/addresses/src/index.ts)
(`SOVEREIGN_AUCTION_HOUSE_FACTORY`).

## Surface v2 deploy

One deploy path for the Surface v2 primitives (docs/pnd-surface-v2-design.md),
deployed in this order: the `Surface` implementation, the `FixedPriceSale`
implementation, `AllowlistGate`, the token `CloneFactory`, the sale
`CloneFactory`, and the `Launcher`. `script/DeploySurfaceV2.s.sol` is the only
deploy script, `script/deploy.sh <env>` is the only wrapper, and
`script/env/<env>.env` holds the per-environment values (no secrets). Anvil,
the fork test, sepolia and mainnet all run the same script and the same
guards; only the env file's values differ.

Simulate first, then broadcast:

```bash
DRY_RUN=1 script/deploy.sh sepolia
script/deploy.sh sepolia
```

`DRY_RUN=1` runs every guard and the full script simulation with no wallet,
no `--broadcast`, and no record written. A dropped connection mid-broadcast
resumes with:

```bash
script/deploy.sh sepolia --resume
```

Keystore setup for `WALLET_MODE=keystore` (sepolia and mainnet):

```bash
cast wallet import ripe0x --interactive
export DEPLOYER_ACCOUNT=ripe0x
```

`DEPLOYER_PASSWORD_FILE` (chmod 600) replaces the interactive password
prompt when set. Mainnet's env file ships `DEPLOYER` and `DEFAULT_REFERRER`
empty on purpose: the wrapper refuses to run, `DRY_RUN` included, until both
are filled in, and the script itself refuses chain id 1 without a default
referrer or with any signer but the ripe0x deployer. `DEFAULT_REFERRER` is
PND's referral address: the launcher copies it into every sale it makes
(paid by `mint(quantity)`), so it should be a Safe or splitter, not a
personal wallet. The launcher's owner, who can change it for later
launches, is the deployer. Both factories land paused (`LAND_PAUSED=true`);
the deployer unpauses them with `setPaused(false)`.

The mainnet deployer is EIP-7702 delegated and accepts only one in-flight
transaction; `deploy.sh` always broadcasts with `--slow` regardless of
target, so a multi-transaction deploy never lands a gapped nonce.

`deploy.sh` needs bash 4 or newer (macOS `/bin/bash` is 3.2; use
`brew install bash`) plus `forge`, `cast` and `jq`, and refuses to start
without them, before anything broadcasts.

The forge script writes nothing. After a real broadcast or `--resume`,
`deploy.sh` takes only the contract names and creation tx hashes from
`broadcast/DeploySurfaceV2.s.sol/<chainId>/run-latest.json` and re-fetches
every receipt from the chain. It requires exactly six creations (one each of
the impls, gate and launcher, two factories), all successful, all from one
signer, at six distinct addresses with code; tells the factories apart by
their on-chain `implementation()`; and re-asserts every postflight value the
script checks, since a resume does not re-simulate it: implementation
versions, each factory's `initSelector`, deployer, pause state (matching
`LAND_PAUSED`) and deprecation, the launcher's factories, owner (the signer)
and `defaultReferrer` (matching `DEFAULT_REFERRER`), the signer against
`DEPLOYER`, and on mainnet the ripe0x deployer and a nonzero referrer. Only
then does it merge the record into the repo's existing per-chain file:
`deployments.mainnet.json` and `deployments.sepolia.json` (read by
[`packages/addresses/src/index.ts`](../packages/addresses/src/index.ts) and
`scripts/generate-docs.ts`) gain `surfaceImplV2`, `saleImplV2`,
`allowlistGate`, `surfaceFactoryV2`, `saleFactoryV2`, `launcherV2`,
`factoryDeployBlock` (the first deploy block) and `txHashes`, merged key by
key so the v1 keys are untouched (Sepolia's top-level `deployer` and
`deployedAt` describe the v1 rehearsal and are never rewritten). `deployments.anvil.json` is the local-chain
equivalent and is gitignored. A simulation has no receipts, so it can never
produce a record.

## TBD deploy

`script/deploy-tbd.sh <env>` deploys the TBD factory: the token
implementation, the stock renderer implementation and `TBDFactory`, through
`script/DeployTBDFactory.s.sol`. It reads the same `script/env/<env>.env` as
`deploy.sh` for the chain, RPC, wallet and deployer, and the factory settings
from `script/env/tbd.env` (owner, fee recipient, fee, exit grace). It writes
`tbdImplementation`, `tbdRendererImplementation`, `tbdFactory` and
`tbdFactoryDeployBlock` into the deploy record from on-chain receipts.

The factory deploys paused. Both deployment and recovery verify this state.
After verification, the factory owner opens creation to everyone in a separate
`setPaused(false)` transaction. The Sepolia rehearsal calls this step `unpause`.

```bash
DRY_RUN=1 script/deploy-tbd.sh sepolia
DEPLOYER_ACCOUNT=ripe0x script/deploy-tbd.sh sepolia
script/deploy-tbd.sh sepolia --resume
```

It always broadcasts with `--slow`, and it measures the chain's creation gas
before sending: Sepolia has charged about 1,530 gas per byte of contract code
since Glamsterdam (EIP-8037), where forge's local run may count 200, so every
gas limit is scaled by what the node asks. `GAS_ESTIMATE_MULTIPLIER` overrides
the measurement. Mainnet needs a clean `main`, takes no setting from the
shell, and needs `TBD_MAINNET_ACK="rehearsed and reviewed"`. The Sepolia factory
is already deployed. Start the rehearsal with
`bash script/tbd-sepolia-rehearsal.sh factory --existing`. Use `ripe0x`
as owner, creator, artist and payout, and set `TBD_COLLECTOR_ACCOUNT`
to an existing local Foundry account name for the `wallets` step.
See the [rehearsal guide](../docs/pnd-tbd.md#the-sepolia-rehearsal).
CI runs the deployment and rehearsal scripts against a private node.

## Surface v2 assurance

Beyond `forge test` (unit, fuzz and invariant suites under
`test/surface/v2/`), CI runs Anvil and deep invariants in
`contracts-anvil-e2e`, Slither in `contracts-static`, and an isolated
mutation campaign on schedule or manual dispatch in `contracts-v2-mutation`.

| Layer | Command (from `contracts/`) | What it proves |
| --- | --- | --- |
| Forge end-to-end | `forge test --match-path test/surface/v2/E2E.t.sol` | One collection's whole life through a real `DeploySurfaceV2` deploy, with every wei accounted for |
| Anvil end-to-end | `bash script/test/e2e-anvil.sh` | `deploy.sh` on a live chain, the record from receipts, a `cast`-driven lifecycle, and the record step refusing tampered broadcast files and config drift |
| Deep invariants | `FOUNDRY_PROFILE=invariant forge test --match-path "test/surface/v2/invariants/*"` | Value conservation, close/renounce finality, ids, cap, seeds, at 512 runs x 100 calls |
| Slither | `slither . --config-file slither.config.json --filter-paths '(^|/)(lib|test|script)/|(^|/)src/(?!surface/v2/)' --fail-none --json /tmp/slither-v2.json && python3 script/test/check-slither.py /tmp/slither-v2.json` | No new medium-or-higher v2 finding |
| Mutation | `python3 script/test/mutate-surface-v2.py --output /tmp/surface-v2-mutations.json` | Each of 55 valid curated mutants makes a v2 test fail; compilation failures do not count as kills |
| Symbolic | `halmos --contract SymbolicSurfaceTest --solver z3 --solver-timeout-branching 120s --solver-timeout-assertion 120s` after a Forge AST build; repeat for `SymbolicSaleTest` and `SymbolicFactoryNamespaceTest` | Cap floor, bounded royalty, referral accounting, and address namespaces in `test/surface/v2/symbolic/` |

Coverage (`forge coverage --match-path "test/surface/v2/**" --report summary`)
is 100% lines, statements, branches and functions on all five v2 contracts.

Slither triage. The `_mint` reentrancy warning is accepted because both
entrypoints are `nonReentrant`; the initializer and `config()` return values
are intentionally unused. The CI checker pins those three medium findings
by ID. Lower-severity findings include the specified mint window, zero
sentinels, pull-payment call, and a false positive about inherited `owner()`.

Aderyn (`aderyn . --path-includes src/surface/v2`) reports two "High"
results, both reviewed: the reentrancy item is an `owner()` read before a
write with no exploitable path, and "weak randomness" is the
`block.prevrandao` seed the spec accepts. Its Low results are
informational (`_mint` over `_safeMint` is deliberate: the sale checks the
receiver).

Halmos 0.3.3 uses etched runtime code with empty clone storage because it
cannot execute Foundry's deployment cheat. The symbolic cap-floor proof
covers both `uint256` inputs; royalty bounds cover every `uint16` price
and `uint256.max`. A full symbolic `uint256` royalty-price proof timed out
at 120 seconds. `Properties.t.sol` separately fuzzes the same rules.

## Regenerating ABIs for the web app

After any contract change:

```bash
forge build
node ../scripts/emit-sovereign-abi.mjs
```
