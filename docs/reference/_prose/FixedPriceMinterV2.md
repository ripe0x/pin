---
title: FixedPriceMinterV2
---

# summary

Exact-payment fixed-price minter for a
[SurfaceV2](/docs/surface/contracts/surface-v2) collection, deployed as one
EIP-1167 clone per collection. `createSurface` on
[the v2 factory](/docs/surface/contracts/factory-v2) clones and grants one;
`SurfaceCreated.primaryMinter` records the address. The clone stores the sale
config (fixed `price`, mint window, payout recipient, per-clone sale ceiling,
Merkle allowlist root, per-recipient cap), takes payment in `mint`, and calls
the collection's `mintTo` to issue tokens. This is a separate deployment from
[FixedPriceMinter](/docs/surface/contracts/fixed-price-minter); there is no
price-strategy pointer here, and payment must equal `price * quantity`
exactly.

`mint` requires exact payment and pays a referral share
(`referralShareBps`, initialized to 0) to the `referrer` argument when
nonzero, the rest to `payoutRecipient`. Proceeds accrue as pull-payment
balances withdrawn through `withdraw`; no ETH is transferred during a mint,
so a reverting recipient does not block minting. `price = 0` is valid config;
there is no separate free-mint or owner-mint entrypoint. An owner mint is
done by granting a separate minter on the collection, calling `mintTo`, and
revoking it before locking the minter set.

The minter has no owner. Config setters check the collection's
`owner()`/`isAdmin`, so a collection ownership transfer also invalidates
delegated admin access to the minter config.

# concepts

### Pricing

The required payment is always `price * quantity`, and `msg.value` must
equal it exactly (`WrongPayment` otherwise). There is no price-strategy
pointer and no overpay-refund path: a payment above or below the exact
amount reverts. `priceOf` returns the same value as a view.

### Gates

Two optional gates, both checked in `mint` and both evaluating the recipient
`to`, not the payer:

- Merkle allowlist (`allowlistRoot` nonzero): the caller passes an
  ABI-encoded `bytes32[]` proof in `data`. The leaf is the OpenZeppelin
  standard-merkle-tree single-address leaf,
  `keccak256(bytes.concat(keccak256(abi.encode(to))))`
- per-recipient cap (`walletCap` nonzero): `mintedBy[to]` plus the requested
  quantity must not exceed the cap; the counter increments after a
  successful mint

Both are live config. `maxMints` is a separate ceiling on this clone's own
total sales, distinct from the collection's supply cap, which bounds every
minter. `mintedBy` counts every successful mint, including those made while
`walletCap` was zero; lowering a cap does not reset prior sales or restore
capacity after a burn or transfer.

### Pull payments

`mint` credits the referral share and the payout as internal balances rather
than transferring during the call; `withdraw(account)` sends a balance out.
`payoutRecipient` is a concrete stored value, enforced nonzero at both
`initialize` and `setPayoutRecipient`, so it is never resolved from the
collection's live `owner()`; a renounced collection keeps paying it. A
balance credited on this clone stays withdrawable after the collection
revokes the minter. Changing `payoutRecipient` affects only later accruals.
For example, a 1 ETH sale at 1000 bps credits 0.1 ETH to a nonzero referrer
and 0.9 ETH to the payout address; with no referrer all 1 ETH accrues to
the payout address. Each account withdraws its credited amount separately.

### Minting from a frontend

The two mint entrypoints share the same guarded path (`_executeMint`
internally), so settlement, gates, and reentrancy protection are identical;
only the caller-facing shape differs. On an allowlisted sale, the one-argument
overload reverts `NotAllowlisted` because it passes empty data; use the full
form with the recipient's encoded proof.

```ts
import {fixedPriceMinterV2Abi} from '@pin/abi';

const required = await client.readContract({
  address: minter, // from SurfaceCreated.primaryMinter
  abi: fixedPriceMinterV2Abi,
  functionName: 'priceOf',
  args: [collector, 1n],
});

// Common case: mint to the caller, no referrer, no gate data.
await walletClient.writeContract({
  address: minter,
  abi: fixedPriceMinterV2Abi,
  functionName: 'mint',
  args: [1n],
  value: required,
});

// Full form: a different recipient, a referrer, or allowlist proof data.
await walletClient.writeContract({
  address: minter,
  abi: fixedPriceMinterV2Abi,
  functionName: 'mint',
  args: [collector, 1n, referrer, '0x'], // data carries a Merkle proof when allowlisted
  value: required,
});
```

## function mint(address,uint256,address,bytes)

access: permissionless (payable; window, ceiling, gate, and payment checks apply)

Takes payment and mints `quantity` tokens to `to`. `to` is the recipient and
the address the gates evaluate; `msg.sender` is the payer. `referrer`, when
nonzero, receives the referral share (`referralShareBps`); zero directs the
full amount to `payoutRecipient`. `data` carries the Merkle proof when an
allowlist is set and is used for nothing else.

Checks, in order: `ZeroQuantity` for `quantity == 0`, `MintNotStarted` before
`mintStart`, `MintEnded` at or after a nonzero `mintEnd`, `MaxMintsExceeded`
past `maxMints`, `NotAllowlisted` on a failing proof, `WalletCapExceeded` past
`walletCap`, then `WrongPayment` for any payment not exactly
`price * quantity`. The `mintTo` call can revert `ExceedsCap` on the
collection's supply cap. On success, credits the referral and payout
balances and emits `Sold` after the collection's `Minted`.

## function mint(uint256)

access: permissionless (payable; window, ceiling, gate, and payment checks apply)

Ergonomic overload for the common case: mints `quantity` tokens to
`msg.sender` with no referrer and no gate data, equivalent to
`mint(msg.sender, quantity, address(0), "")`. Same checks, settlement, and
`Sold` emission as the four-argument form. Use the four-argument form for a
different recipient, a referrer, or allowlist proof data.

## function withdraw

access: permissionless (funds go only to `account`)

Sends `account` its owed pull-payment balance. Any caller may invoke it; the
transfer goes to `account`. Reverts `ZeroAccount` for the zero address,
`NothingToWithdraw` for a zero balance, and `WithdrawFailed` if the transfer
reverts, leaving the balance intact. Emits `Withdrawn`.

## function setPrice

access: collection owner or admin (`onlyCollectionOwnerOrAdmin`, else `NotAuthorized`)

Sets the fixed price per token. Emits `PriceSet`.

## function setMintWindow

access: collection owner or admin (`onlyCollectionOwnerOrAdmin`, else `NotAuthorized`)

Sets the sale window. Reverts `BadMintWindow` unless `end` is 0 (open-ended)
or strictly after `start`. Emits `MintWindowSet`.

## function setPayoutRecipient

access: collection owner or admin (`onlyCollectionOwnerOrAdmin`, else `NotAuthorized`)

Sets the stored payout address for future mints. Reverts
`PayoutRecipientRequired` for the zero address. Balances already credited
stay at the address they were credited to. Emits `PayoutRecipientSet`.

## function setMaxMints

access: collection owner or admin (`onlyCollectionOwnerOrAdmin`, else `NotAuthorized`)

Sets this clone's sale ceiling (0 = unlimited), checked against
`totalMinted`. Distinct from the collection's supply cap. Emits
`MaxMintsSet`.

## function setAllowlistRoot

access: collection owner or admin (`onlyCollectionOwnerOrAdmin`, else `NotAuthorized`)

Sets the Merkle allowlist root, or zero for no allowlist. Emits
`AllowlistRootSet`.

## function setWalletCap

access: collection owner or admin (`onlyCollectionOwnerOrAdmin`, else `NotAuthorized`)

Sets the per-recipient cap (0 = unlimited), checked against `mintedBy[to]`.
Counted per recipient on this clone only. Emits `WalletCapSet`.

## function setReferralShareBps

access: collection owner or admin (`onlyCollectionOwnerOrAdmin`, else `NotAuthorized`)

Sets the referral share in bps. Reverts `ReferralShareAboveCap` above
`MAX_REFERRAL_SHARE_BPS`. Emits `ReferralShareSet`.

## function rescueStrayETH

access: collection owner or admin (`onlyCollectionOwnerOrAdmin`, else `NotAuthorized`)

Sends `to` the ETH balance above the sum of pull-payment balances. Owed
balances are not swept. Reverts `ZeroAccount` for the zero address,
`NoStrayETH` when the surplus is zero, and `RescueFailed` if the transfer
reverts. Emits `StrayETHRescued`.

## function initialize

access: deployer one-shot for a collection with no owner; otherwise collection owner or admin (`NotAuthorized`); `initializer` rejects repeats with `InvalidInitialization`

Sets the collection binding and the sale config once; the collection binding
has no setter. Reverts `CollectionRequired` for a zero collection,
`NotAContract` for a collection with no code, `BadMintWindow` for a nonzero
`mintEnd` not after `mintStart`, and `PayoutRecipientRequired` for a zero
payout recipient. `createSurface` calls this in the transaction that clones
the token, before its owner is initialized. For a live collection with a
nonzero owner, the caller must be that owner or an admin, else `NotAuthorized`.
The implementation constructor disables initializers, so only a clone is
initialized, once. Emits `MinterConfigured`.

## function MAX_REFERRAL_SHARE_BPS

Hard ceiling for the referral share: 1000 bps, 10%. `setReferralShareBps`
rejects anything above it.

## function referralShareBps

The live referral share in bps. Initialized to 0; applied only when a mint's
`referrer` is nonzero. Not a protocol fee.

## function collection

The collection this clone sells for. Set at `initialize`; no setter.

## function price

The fixed price per token in wei. Payment must equal `price * quantity`
exactly.

## function priceOf

The required payment in wei to mint `quantity` tokens to `to`:
`price * quantity`. Takes no gate data, since pricing is a function of
quantity only. Does not check the gates or the window.

## function mintStart

Sale window start in unix seconds; 0 means open immediately.

## function mintEnd

Sale window end in unix seconds; 0 means open-ended.

## function payoutRecipient

The stored artist payout address. Never zero once set: enforced nonzero at
both `initialize` and `setPayoutRecipient`, and never derived from the
collection's live `owner()`, so a renounced collection keeps paying it.

## function maxMints

This clone's sale ceiling (0 = unlimited), checked against `totalMinted`.

## function totalMinted

Tokens minted through this clone, the counter behind `maxMints`.

## function totalMintedByThisMinter

Alias for `totalMinted`, under a name a client reading across multiple
minters can use unambiguously: the count minted through this clone, not the
collection's lifetime count.

## function saleCap

Alias for `maxMints`: this clone's own sale ceiling, distinct from the
collection's `supplyCap`.

## function allowlistRoot

The Merkle allowlist root, or zero for no allowlist.

## function walletCap

The per-recipient cap (0 = unlimited), checked against `mintedBy`.

## function mintedBy

Tokens minted to a recipient through this clone, the counter behind
`walletCap`. Incremented after every successful mint, including when the cap
is zero. Burns and transfers do not decrement it.

## function pendingWithdrawal

The pull-payment balance in wei owed to an account, withdrawn with
`withdraw`.

## event Sold

Emitted once per `mint` call. Indexed by `payer` (`msg.sender`), `to`, and
`referrer`. `paid` is the settled price; `firstTokenId` is the first id of
the minted range, matching the collection's `Minted` from the same call. The
ABI is the same across every clone, so one indexer handler covers all of
them.

## event ReferralPaid

Emitted when a nonzero referral cut is credited. Indexed by `referrer`, with
the `amount` in wei.

## event Withdrawn

Emitted when a pull-payment balance is paid out. Indexed by `account`, with
the `amount` in wei.

## event MinterConfigured

Emitted at `initialize` with the collection binding and the opening sale
config. Indexed by `collection`. Each field has its own update event
afterward.

## event PriceSet

Emitted when the fixed price changes with `setPrice`.

## event MintWindowSet

Emitted when the window changes with `setMintWindow`.

## event PayoutRecipientSet

Emitted when the payout address changes with `setPayoutRecipient`. Indexed by
`payoutRecipient`. Affects future accruals.

## event MaxMintsSet

Emitted when the sale ceiling changes with `setMaxMints`.

## event AllowlistRootSet

Emitted when the allowlist root changes with `setAllowlistRoot`.

## event WalletCapSet

Emitted when the per-recipient cap changes with `setWalletCap`.

## event ReferralShareSet

Emitted when the referral share changes with `setReferralShareBps`.

## event StrayETHRescued

Emitted when `rescueStrayETH` sweeps unowed ETH. Indexed by `to`, with the
`amount` in wei.

## event Initialized

OpenZeppelin Initializable event, emitted once when the clone is initialized.

## error ZeroQuantity

`mint` was called with `quantity == 0`.

## error MintNotStarted

`mint` was called before `mintStart`.

## error MintEnded

`mint` was called at or after a nonzero `mintEnd`.

## error MaxMintsExceeded

The call would cross this clone's `maxMints` ceiling.

## error NotAllowlisted

An allowlist root is set and the proof in `data` does not prove `to` is on
the list. Pass the recipient's proof as an ABI-encoded `bytes32[]`.

## error WalletCapExceeded

The call would push `mintedBy[to]` past `walletCap`.

## error WrongPayment

A mint did not send exactly `price * quantity`.

## error Underpayment

Declared on the shared `IMinter` interface for a price-strategy branch this
minter does not have. Not reachable: every mint here goes through the
`WrongPayment` exact-payment check instead.

## error NothingToWithdraw

`withdraw` was called for an account with a zero balance.

## error WithdrawFailed

The transfer in `withdraw` reverted, for example a recipient that rejects
ETH. The balance is left intact.

## error ZeroAccount

`withdraw` or `rescueStrayETH` was passed the zero address.

## error NoStrayETH

`rescueStrayETH` found no ETH above the owed balances.

## error RescueFailed

The transfer in `rescueStrayETH` reverted.

## error NotAuthorized

A config setter or `rescueStrayETH` was called by an address that is neither
the collection's owner nor one of its admins, or `initialize` was called
without that authority against a collection with a nonzero owner.

## error CollectionRequired

`initialize` was given the zero address as the collection.

## error NotAContract

`initialize` was given a nonzero collection address with no code.

## error BadMintWindow

`initialize` or `setMintWindow` was given a nonzero `mintEnd` not strictly
after `mintStart`. Use `mintEnd = 0` for open-ended.

## error PayoutRecipientRequired

`initialize` or `setPayoutRecipient` was given the zero address. Both write
points reject zero, so `_settle` never has to resolve a fallback.

## error ReferralShareAboveCap

`setReferralShareBps` was given a share above `MAX_REFERRAL_SHARE_BPS`.

## error InvalidInitialization

OpenZeppelin Initializable error: `initialize` was called more than once, or
on the implementation whose initializers are disabled.

## error NotInitializing

OpenZeppelin Initializable error: an `onlyInitializing` step ran outside an
active initialization.

## error ReentrancyGuardReentrantCall

OpenZeppelin ReentrancyGuard error: a `nonReentrant` function was
re-entered.
