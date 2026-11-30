---
title: Overview
description: Surface V1 and V2 collections, their contracts, deployment status, and version-specific guarantees.
---

# Overview

Surface is PND's artist-owned ERC721 collection protocol. Each collection is
an immutable EIP-1167 clone: no proxy admin and no implementation upgrade.
The token handles ownership, supply, seeds, royalties, renderer selection,
and minter authorization. An authorized minter handles the sale and holds
its proceeds; a renderer supplies the artwork and metadata.

**There are two separate contract generations.** V1 is recorded on Ethereum
mainnet. V2 is the latest sequential art core, recorded on Sepolia only;
no V2 mainnet deployment is recorded. These are separate factories and
implementations. Existing V1 collections do not upgrade to V2.

## Choose the right version

| Behavior | V1 | V2 |
| --- | --- | --- |
| Token | [Surface](/docs/surface/contracts/surface), or `PooledSurface` | [SurfaceV2](/docs/surface/contracts/surface-v2) |
| Factory | [SurfaceFactory](/docs/surface/contracts/factory) | [SurfaceFactoryV2](/docs/surface/contracts/factory-v2) |
| Canonical sale | [FixedPriceMinter](/docs/surface/contracts/fixed-price-minter) | [FixedPriceMinterV2](/docs/surface/contracts/fixed-price-minter-v2) |
| Ids | Sequential or pooled | Sequential only; burned ids are never reused |
| Pricing | Fixed price or a price strategy | Exact-payment fixed price; other pricing needs a custom minter |
| Referral default / maximum | 10% / 10% | 0% / 10% |
| Seeds | Derived and stored at mint | Derived, minter-supplied, or read from an init-only external source |
| One-way locks | Renderer pointer, supply cap, minter set | Those three plus royalty bps and recipient |
| Seal | No `seal()` entrypoint | Owner-only `seal()` engages all four locks and renounces ownership |

Start with [Surface V2](/docs/surface/guides/surface-v2) for the current
art core. The [V1 deployment guide](/docs/surface/guides/deploy-a-collection)
and [V1 mint guide](/docs/surface/guides/mint) retain examples for existing
V1 integrations. V2 has a different factory signature and sale struct;
use its ABI rather than sending a V1 factory call to a V2 address.

## Deployment status

These values come from the repository's deployment records, not a fresh
onchain check. Read the factory's live `paused()` and `deprecated()` before
preparing a deployment. A pause or deprecation stops new collections;
it does not change existing clones.

| Network | V1 factory | V2 factory |
| --- | --- | --- |
| Ethereum mainnet, chain 1 | [`{{addr:surfaceFactory}}`](https://evm.now/address/{{addr:surfaceFactory}}?chainId=1) | No deployment recorded |
| Sepolia, chain 11155111 | [`0xAB8F7b96e6c8f850B6089447F903dbC4aE6e4ac0`](https://sepolia.etherscan.io/address/0xAB8F7b96e6c8f850B6089447F903dbC4aE6e4ac0) | [`0x48Fa2D562650F962acad67C5dE9C7a1ED6ed61DE`](https://sepolia.etherscan.io/address/0x48Fa2D562650F962acad67C5dE9C7a1ED6ed61DE) |

The [addresses page](/docs/introduction/addresses) and
[protocol manifest](/protocol-manifest.json) list **mainnet** deployments.
A null V2 singleton address means no mainnet deployment is recorded, even
though a Sepolia rehearsal deployment exists. A clone's null address means
you must discover its per-collection address through the factory.

`DefaultRenderer` and `RenderAssets` have no mainnet deployment recorded.
They are optional shared modules. A collection can use its own deployed
[`IRenderer`](/docs/surface/contracts/i-renderer); a zero renderer only works
when the factory provides a nonzero default.

## Modules and authority

Both versions have a renderer pointer and a set of authorized minters.
`primaryMinter()` is the frontend's default endpoint, not the full set of
addresses allowed to mint. Each authorized minter remains independently
callable, subject to the token's supply cap.

Owners and their admins manage unlocked settings. Admin grants are tied to
the owner that granted them, so ownership transfer or renunciation
invalidates those grants. Creator attribution is a two-sided handshake:
the collection lists a creator, and that creator claims the collection
in [Catalog](/docs/catalog/overview).

A renderer pointer lock does not freeze a mutable renderer's internal state.
A minter-set lock does not freeze sale configuration or stop existing minters.
Locking an uncapped supply preserves an uncapped supply. In V2, `seal()`
also removes collection owner/admin control, but cannot freeze independent
renderer or seed-source state. Check the modules as well as the lock flags.

## Seeds and provenance

V1 stores a derived seed for each minted token. V2 can store a derived or
minter-supplied seed, or defer to an external `seedSource` fixed at init.
A fixed source address can still have changing behavior or revert, so seed
stability depends on that source's implementation. Neither default seed
formula is a secure randomness oracle.

Sequential token ids are the mint order. `Minted` events carry the issuing
minter, recipient, id range, and mint index. Burns do not restore sequential
mint capacity. See [Seed and provenance](/docs/surface/concepts/mint-marks-and-entropy)
and [Id modes](/docs/surface/concepts/id-modes).

## Payments and referrals

The canonical minters hold sale proceeds as pull-payment balances. Anyone
can call `withdraw(account)`; the ETH always goes to that account. With no
referrer, the full sale price accrues to the configured payout recipient.
There is no protocol fee in either canonical Surface minter. A custom minter
sets its own terms.

For example, a V2 mint priced at 0.1 ETH credits 0.1 ETH to payout at the
default 0% referral share. If the owner or admin sets 1000 bps and a nonzero
referrer is supplied, it credits 0.01 ETH to that referrer and 0.09 ETH to
payout. These are example sale amounts, excluding transaction gas.

## Where to go next

- [Surface V2](/docs/surface/guides/surface-v2): deployment, minting, seeds, and permanence
- [Slots and modules](/docs/surface/concepts/four-slots) and [Types](/docs/surface/concepts/types): shared concepts and version differences
- [SurfaceV2 API](/docs/surface/contracts/surface-v2), [V2 factory API](/docs/surface/contracts/factory-v2), and [V2 minter API](/docs/surface/contracts/fixed-price-minter-v2): exact signatures, access control, events, and errors
- [Write a minter](/docs/surface/guides/write-a-minter) and [Write a renderer](/docs/surface/guides/write-a-renderer): custom modules
- [ABIs and the protocol manifest](/docs/offchain/abis-and-manifest): machine-readable integration data
