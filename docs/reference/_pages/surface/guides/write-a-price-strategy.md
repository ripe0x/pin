---
title: Write a price strategy
description: Implement IPriceStrategy's view-only priceOf, install it on the minter with setPriceStrategy, and two worked examples.
---

# Write a price strategy

**V1 only.** [FixedPriceMinterV2](/docs/surface/contracts/fixed-price-minter-v2)
has no `priceStrategy` field or `setPriceStrategy`. On v2, implement dynamic
pricing inside a custom authorized minter; see
[Write a minter](/docs/surface/guides/write-a-minter) and
[Surface v2](/docs/surface/guides/surface-v2).

A price strategy is a swappable module that quotes the price for a mint. It is
the optional price slot inside the canonical
[FixedPriceMinter](/docs/surface/contracts/fixed-price-minter), the one
thing the minter calls to determine `msg.value` requirements when a fixed price
does not fit.

```solidity
interface IPriceStrategy {
    function priceOf(
        address collection,
        address minter,
        uint256 quantity
    ) external view returns (uint256);
}
```

- `collection`: the collection being minted, passed explicitly so one strategy
  instance can serve many collections
- `minter`: the mint recipient the quote is for; `FixedPriceMinter` passes the
  mint's `to` address, the same address its gates evaluate
- `quantity`: tokens requested in this call

The return value is the total price in wei for `quantity` tokens.

A strategy takes no caller-supplied data. The price is a function of
`(collection, minter, quantity)` and chain state only, so a collector cannot
steer their own quote. Caller input belongs to the gate path (the allowlist
proof), which the minter keeps separate. Pricing that needs a caller-chosen
selector belongs in a dedicated minter.

## Why it's view-only

`priceOf` is a `view` function: it cannot write state, hold funds, or make an
external call that changes anything. The minter reads the quote once per mint
and keeps custody of the funds itself (it calls `priceOf` a single time and
reuses that value for both the payment check and the settlement split), so the strategy does not receive custody of the mint payment. A malicious or
broken strategy can still quote an unwanted price, consume gas, or revert; its
selection is a collection-owner/admin trust decision. A work whose economics need to hold or move funds (per-token
backing, an ERC20 swap) uses a custom minter instead of a strategy; see
[Write a minter](/docs/surface/guides/write-a-minter).

Because it is a view, a strategy is free to read anything readable:
`block.basefee`, the collection's own state via
[ISurfaceView](/docs/surface/contracts/i-surface-view), companion contracts
(lock counters, attestation boards), or any other onchain data. It just cannot
act on what it reads.

## Installing a strategy

```solidity
function setPriceStrategy(address strategy) external; // on the minter; collection owner or admin
```

`setPriceStrategy` lives on the minter, not the token, and is authorized by the
collection's owner or an admin (the minter borrows that authority). Setting
`address(0)` reverts to the minter's stored fixed `price`. A minter with no
strategy set uses that stored price directly; setting a strategy overrides it
entirely, including for the `priceOf` reads mint surfaces use to display a live
quote.

## Example: fixed price per collection

The simplest useful strategy: a shared singleton that serves a fixed
per-collection price, set by each collection's own owner or an admin (useful
when a factory-level default should apply across many collections).

```solidity
// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {IPriceStrategy} from "./interfaces/IPriceStrategy.sol";

interface ISurfaceAuth {
    function owner() external view returns (address);
    function isAdmin(address account) external view returns (bool);
}

contract FixedPriceStrategy is IPriceStrategy {
    mapping(address => uint256) public priceOf_; // collection => wei per token

    event PriceSet(address indexed collection, uint256 price);

    function setPrice(address collection, uint256 price) external {
        require(
            msg.sender == ISurfaceAuth(collection).owner() || ISurfaceAuth(collection).isAdmin(msg.sender),
            "not collection owner or admin"
        );
        priceOf_[collection] = price;
        emit PriceSet(collection, price);
    }

    function priceOf(address collection, address, uint256 quantity)
        external
        view
        override
        returns (uint256)
    {
        return priceOf_[collection] * quantity;
    }
}
```

## Example: dynamic, reads chain state

A basefee-scaled price, the reference shape for participatory or evolving works
(TBAM-style pricing: `basefee x f(companion state)`). This example scales with
`block.basefee` and a per-collection multiplier the owner or an admin sets,
clamped to a floor:

```solidity
// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;

import {IPriceStrategy} from "./interfaces/IPriceStrategy.sol";

interface ISurfaceAuth {
    function owner() external view returns (address);
    function isAdmin(address account) external view returns (bool);
}

contract BasefeeScaledStrategy is IPriceStrategy {
    struct Config {
        uint256 floor;       // wei, minimum price per token
        uint256 multiplier;  // basefee scalar, 18-decimal fixed point
    }

    mapping(address => Config) public configOf;

    event ConfigSet(address indexed collection, uint256 floor, uint256 multiplier);

    function setConfig(address collection, uint256 floor, uint256 multiplier) external {
        require(
            msg.sender == ISurfaceAuth(collection).owner() || ISurfaceAuth(collection).isAdmin(msg.sender),
            "not collection owner or admin"
        );
        configOf[collection] = Config({floor: floor, multiplier: multiplier});
        emit ConfigSet(collection, floor, multiplier);
    }

    function priceOf(address collection, address, uint256 quantity)
        external
        view
        override
        returns (uint256)
    {
        Config memory c = configOf[collection];
        uint256 perToken = (block.basefee * c.multiplier) / 1e18;
        if (perToken < c.floor) perToken = c.floor;
        return perToken * quantity;
    }
}
```

Because `priceOf` reads `block.basefee` at call time, the quote a collector
sees offchain can move before their transaction lands. The minter handles this
the same way for any strategy: it requires `msg.value >= required` rather than
an exact match, and refunds the excess as a pull payment claimable via
`withdraw`. See [Mint](/docs/surface/guides/mint) for the full
payment-resolution rule.

## Reading the current price

```bash
cast call <MINTER_ADDRESS> "priceOf(address,uint256)(uint256)" \
  0xRecipientAddress 1 \
  --rpc-url https://mainnet.gateway.tenderly.co
```

The minter's `priceOf` resolves through whichever strategy is set (or the
stored price if none is), so callers never need to know which is active.

See [IPriceStrategy](/docs/surface/contracts/i-price-strategy) for the
generated interface reference, and
[Slots and modules](/docs/surface/concepts/four-slots) for how this slot
relates to the renderer and the minter.
