---
title: Overview
description: Current Surface V2 primitives, V1 collections, deployment addresses, and integration boundaries.
---

# Overview

Surface is PND's artist-owned ERC721 collection protocol. Each collection is
an immutable EIP-1167 clone with its own storage and owner. The current V2
system separates the token, sale, gate, and deployment plumbing into small
contracts. The launcher wires a collection and sale in one transaction.

**V1 and the current V2 primitives have recorded Ethereum mainnet deployments.**
V2 deployed on October 30, 2026, at factory block 26308156; the deployment
was recorded in the repository on November 12. The September V2 testnet
rehearsal used different contracts and was superseded before mainnet.

## Choose the right version

| Behavior | V1 | Current V2 |
| --- | --- | --- |
| Token reference | [Surface](/docs/surface/contracts/surface) | [Surface (V2)](/docs/surface/contracts/surface-v2) |
| Deployment | [SurfaceFactory](/docs/surface/contracts/factory) | Token and sale [CloneFactory](/docs/surface/contracts/clone-factory), normally composed by [Launcher](/docs/surface/contracts/launcher) |
| Canonical sale | [FixedPriceMinter](/docs/surface/contracts/fixed-price-minter) | [FixedPriceSale](/docs/surface/contracts/fixed-price-sale) |
| Ids | Sequential or pooled | Sequential only; burned ids are never reused |
| Mint authority | Authorized minter set, with a primary endpoint | One `minter()` address |
| Management | Owner and owner-granted admins | Owner only, single-step ownership transfer |
| Permanence | Separate renderer, supply, and minter locks | Renounce ownership to freeze token setters and canonical-sale settings together |
| Pricing | Fixed price or a price strategy | Exact-payment fixed price; other pricing needs a custom minter |
| Referral | Starts at 10%, adjustable up to 10% | Constant 5%; eligible nonzero referrer receives it |
| Seeds | Derived and stored, including a mint-index input | Derived and stored from `prevrandao`, collection, and token id |
| Renderer reads | V1 `ISurfaceView` / `SurfaceConfig` | Flat V2 `config()` tuple and scalar getters; no V1-compatible config struct |
| Creator attribution | Collection listing plus Catalog claim | No creator roster or Catalog pointer on the token |

Start with the [V2 integration guide](/docs/surface/guides/surface-v2).
Existing [V1 deployment](/docs/surface/guides/deploy-a-collection) and
[V1 mint](/docs/surface/guides/mint) guides retain their version-specific
examples. Neither V1 collections nor the old September V2 testnet clones
upgrade into the current primitives.

## The current primitives

- **Surface** holds ERC721 ownership, stored seeds, renderer, minter, supply
  cap, name/symbol, and EIP-2981 royalty. It has no sale logic or admin role
- **FixedPriceSale** holds price, mint window, caps, gate, payout, and pull-payment
  balances. Its configuration authority comes from the collection's owner
- **AllowlistGate** is an ownerless gate. Each collection owner controls that
  collection's root; it checks a recipient's proof
- **CloneFactory** has two deployments, one for tokens and one for sales.
  Each creates and initializes clones atomically and emits `Created`
- **Launcher** composes the two factories, predicts the sale address, and
  emits `Launched(owner, collection, sale)`. Its owner may change the default
  referrer for future launches, without changing an existing sale

There is no `SurfaceFactoryV2.createSurface`, `FixedPriceMinterV2`, admin set,
`mintToSeeded`, external `seedSource`, individual lock, `seal`, or `permanence`
entrypoint in the current primitives. Those names belong to the superseded
September implementation. Use `surfaceTokenV2Abi`, `fixedPriceSaleAbi`,
`cloneFactoryAbi`, `launcherAbi`, and `allowlistGateAbi`.

## Deployment status

These are repository deployment records, not a fresh check of the factories'
current state. Both V2 factories landed paused. Read each factory's live
`paused()` and `deprecated()` before preparing a launch. These gates affect
new clones, not existing collections or sales.

| Current V2 contract | Ethereum mainnet, chain 1 |
| --- | --- |
| Token implementation | `{{addr:surfaceImplV2}}` |
| Sale implementation | `{{addr:saleImplV2}}` |
| Token CloneFactory | `{{addr:surfaceFactoryV2}}` |
| Sale CloneFactory | `{{addr:saleFactoryV2}}` |
| Launcher | `{{addr:launcherV2}}` |
| AllowlistGate | `{{addr:allowlistGate}}` |

The current Sepolia deployment uses factory block 12029161 and Launcher
`0x7F3e9B843845Aa44A1860bB1C343D7554920Fb59`. The September factory
`0x48Fa2D562650F962acad67C5dE9C7a1ED6ed61DE` is historical and is not the
current token factory. The [addresses page](/docs/introduction/addresses)
and [protocol manifest](/protocol-manifest.json) describe mainnet.

The V1 factory remains `{{addr:surfaceFactory}}`. Its collections and
canonical minters retain their V1 code. The removed `DefaultRenderer`,
`RenderAssets`, and `ScriptyRenderer` stock modules are historical ABI
exports, not required parts of a current V2 launch. Artists provide a
renderer contract implementing [IRenderer](/docs/surface/contracts/i-renderer).

## Permanence and live artwork

V2 owners may change the renderer, minter, supply cap, royalty, name, and
symbol. Renouncing ownership removes that authority, including the authority
borrowed by the canonical sale and gate. Do it only after choosing the final
configuration: there are no independent locks or recovery admin.

Renouncing does not stop an existing sale from minting within its rules.
To permanently end minting, set the minter to zero before renouncing.
A frozen uncapped collection remains uncapped. Freezing a renderer pointer
does not freeze live inputs or mutable state inside the renderer itself.

## Payments and referrals

The V2 sale requires exactly `price * quantity`. `mint(quantity)` uses its
stored default referrer; `mintWithReferral(to, quantity, referrer, data)`
allows an explicit referrer and gate data. The referral is a constant 5%.
A zero referrer, the collection itself, or the sale itself receives no
referral allocation; the full price goes to payout.

For example, a 0.1 ETH mint with an eligible nonzero referrer credits
0.005 ETH to that referrer and 0.095 ETH to payout. No eligible referrer
credits all 0.1 ETH to payout. These are sale amounts excluding gas.
Proceeds stay in the sale as pull balances until withdrawn. Anyone can
trigger `withdraw(account)`, but the credited account receives the funds;
`withdrawTo(to)` lets a creditor redirect its own balance.
