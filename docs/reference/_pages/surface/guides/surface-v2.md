---
title: Surface V2
description: Use the latest sequential art core: V2 deployment and minting, seed resolution, royalty locking, and sealing.
---

# Surface V2

V2 is a separate sequential ERC721 art core, with its own
[factory](/docs/surface/contracts/factory-v2) and
[canonical minter](/docs/surface/contracts/fixed-price-minter-v2).
It has no pooled mode or canonical price-strategy slot. It adds supplied
seeds, an optional external seed source, a royalty lock, and `seal()`.
V1 collections keep their existing implementation.

## Network and ABI

The repository records a Sepolia factory at
[`0x48Fa2D562650F962acad67C5dE9C7a1ED6ed61DE`](https://sepolia.etherscan.io/address/0x48Fa2D562650F962acad67C5dE9C7a1ED6ed61DE),
chain 11155111, deployment block 11704552. It records no V2 mainnet deployment.
Do not use the V1 mainnet factory as a substitute. These are deployment-record
facts; confirm current code and pause/deprecation state on the intended network.

Use the matching typed ABIs:

```ts
import {surfaceV2Abi, surfaceFactoryV2Abi, fixedPriceMinterV2Abi} from '@pin/abi';
```

Outside the monorepo, use [`SurfaceV2.json`](/abis/SurfaceV2.json),
[`SurfaceFactoryV2.json`](/abis/SurfaceFactoryV2.json), and
[`FixedPriceMinterV2.json`](/abis/FixedPriceMinterV2.json).
The [protocol manifest](/protocol-manifest.json) is mainnet-only, so its V2
factory address remains null until a mainnet deployment is recorded.

## Deploy a collection

The canonical factory path deploys and initializes the collection and its
minter together. The caller selects the owner, renderer, token config,
sale config, creator list, and seed source.

```solidity
struct SaleConfig {
    uint256 price;
    uint64 mintStart;
    uint64 mintEnd;
    address payoutRecipient;
    uint256 maxMints;
    bytes32 allowlistRoot;
    uint256 walletCap;
}

function createSurface(
    string calldata name,
    string calldata symbol,
    address owner,
    SurfaceConfig calldata cfg,
    SaleConfig calldata sale,
    address[] calldata creators,
    address seedSource
) external returns (address collection, address minter);
```

`SurfaceConfig` keeps the shared [token-config fields](/docs/surface/concepts/types#surfaceconfig).
Supply cap 0 is uncapped; nonzero caps bound mints ever. Provide a deployed
renderer, or confirm the factory has a usable default. `creators` seeds the
collection's side of the Catalog attribution handshake. `seedSource =
address(0)` selects locally derived seeds; a nonzero source must have code
and is fixed for the life of the collection.

V2 `SaleConfig` has **no `priceStrategy` field**. `price` is wei per token;
`maxMints` is this minter's lifetime sale ceiling, separate from the token's
supply cap. `walletCap` and the allowlist apply to the recipient, including
when another wallet pays. Zero disables each cap or allowlist. A zero
`payoutRecipient` defaults to the owner argument at deploy time; subsequent
ownership transfer does not redirect that payout.

`mintStart = 0` opens immediately. `mintEnd = 0` is open-ended. Otherwise,
the window admits `mintStart <= block.timestamp < mintEnd`. A configured
end must be later than the start.

Read `SurfaceCreated` from the receipt for the collection and primary
minter. For bespoke sales, use `createSurfaceCustom` with your own authorized
minters; its exact signature is on the [factory page](/docs/surface/contracts/factory-v2#createsurfacecustom).
There is no `createPooledSurface` in V2.

## Mint and withdraw

Read the collection's current `primaryMinter()`, confirm `isMinter(minter)`,
and use that minter's ABI. The canonical V2 minter accepts:

```solidity
function mint(address to, uint256 quantity, address referrer, bytes calldata data) external payable;
function mint(uint256 quantity) external payable;
function priceOf(address to, uint256 quantity) external view returns (uint256);
function withdraw(address account) external;
```

Send exactly `price * quantity` wei. Both underpayment and overpayment
revert. The short overload mints to the payer with no referrer or allowlist
proof. For allowlisted sales, the full overload's `data` is
`abi.encode(bytes32[] proof)`, proving the recipient's leaf. See the
[minter reference](/docs/surface/contracts/fixed-price-minter-v2#mintaddress-uint256-address-bytes)
for proof construction and all gates.

Referral share starts at **0 bps**, configurable up to **1000 bps (10%)**
by the collection owner/admin. A 0.1 ETH mint at 1000 bps with a nonzero
referrer credits 0.01 ETH to that referrer and 0.09 ETH to payout.
Without a referrer, payout receives the full 0.1 ETH. Proceeds stay in the
minter until withdrawal. Anyone may trigger `withdraw(account)`, but only
the credited account receives its balance. Changing payout affects future
credits; it does not move an earlier recipient's accrued balance.

## Seed resolution

An authorized minter calls `mintTo(to, quantity)` or
`mintToSeeded(to, seeds)`. The token assigns sequential ids for both paths.
The canonical fixed-price minter uses `mintTo`; supplying literal seeds
requires a custom authorized minter.

| Input for a token | Stored seed | `tokenSeed(id)` returns |
| --- | --- | --- |
| Nonzero supplied seed | Supplied value | Stored value, ahead of any external source |
| Default seed, no external source | `keccak256(abi.encode(block.prevrandao, address(this), tokenId))` | Stored value |
| Default seed, external source set | No seed written | `ISeedSourceV2(seedSource).seedOf(address(this), tokenId)` |

A zero entry in `mintToSeeded` chooses the default path; it is not a literal
zero seed. The source interface is:

```solidity
function seedOf(address collection, uint256 tokenId) external view returns (bytes32);
```

Source calls may revert or change their result if the source permits that.
The token cannot replace the source later. `tokenSeed` remains readable for
burned ids, and rejects ids outside `1..mintsEver`. Read the seed from the
contract rather than recomputing V1's different formula. Default entropy
is public-chain-derived and unsuitable as secure randomness for valuable prizes.

## Locks and sealing

`lockRenderer`, `lockSupply`, and `lockMinter` retain their separate meanings.
V2 adds `lockRoyalty()`, which freezes bps and payee. If the stored receiver
is zero, locking snapshots the current owner as the payee first, so later
ownership changes cannot redirect locked royalties.

Owner-only `seal()` engages all four locks that are still open, then
renounces ownership. The former owner and its admins lose collection
management authority. Already authorized minters can continue minting under
the frozen cap and their own rules. Sealing with no authorized minter ends
minting permanently; sealing an uncapped collection leaves it uncapped.

`permanence()` returns renderer, supply, minter, and royalty lock flags,
`sealed_`, and `version_`. `sealed_` means `owner() == address(0)`; a direct
renunciation can set it without engaging every lock. Read every flag.
Neither sealing nor locking the renderer pointer freezes mutable state in
external renderers or seed sources. Sale configuration is not frozen by
`lockMinter`; it freezes the grant set. Sealing removes the collection
owner/admin authority used by the canonical minter's setters.

V2 also rejects minting or transferring a token into the collection itself
with `SelfCustodyRejected`. Burns use holder/approved authorization and do
not restore mint capacity or reuse ids.
