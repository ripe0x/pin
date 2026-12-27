# PND Premint: reviewer brief

For an outside reviewer picking this up cold. What it is and why it is built this way is in [pnd-premint.md](pnd-premint.md). This file is scope, trust boundaries, what has been checked, and what has not.

Nothing here has been reviewed by anyone outside the session that wrote it. Treat every claim below as the author's, to be verified.

## Scope

| File | Lines | nSLOC |
| --- | --- | --- |
| `contracts/src/premint/Premint.sol` | 565 | 350 |
| `contracts/src/premint/PremintRenderer.sol` | 131 | 91 |
| `contracts/src/premint/interfaces/IPremint.sol` | 107 | 76 |
| `contracts/src/premint/interfaces/IPremintRenderer.sol` | 11 | 5 |

Out of scope: the deploy script, tests, and everything else in the repository. Premint imports nothing from Surface.

Build: solc 0.8.24, optimizer 200 runs, no via IR (the repository default profile). Dependencies: OpenZeppelin Contracts 5.1.0 (`ERC721`, `ReentrancyGuard`, `IERC2981`), Solady 0.1.26 (`SafeTransferLib`, `LibString`, `Base64`). Runtime size: Premint about 15.2 KB, renderer about 5.3 KB.

Deployment model: one `Premint` per project, deployed directly. No proxy, no clone, no factory, no initializer.

## Roles

| Role | Can | Cannot |
| --- | --- | --- |
| Artist | Point the renderer, freeze it, open the public sale once at or above the floor, call `lastCall` once, post notes, change the payout address, hand the role over in two steps | Change any term, mint for free, move a holder's token, touch `held` except through `claim`, extend the stream, reopen remint, pause anything |
| Holder of an early copy | `exit` while streaming, `refund` after a failed raise, transfer freely | Exit a public copy, exit after the stream ends |
| Anyone | `mint`, `remint`, `mintPublic`, `finalize`, `claim` (pays the payout address), `claimFee` (pays the fee recipient), `refundBatch` (pays current owners) | Redirect any payout |
| Fee recipient | Receive the fee | Anything else. It is immutable |

There is no owner beyond the artist, no pause, no rescue and no upgrade.

## External calls

| Where | Call | Notes |
| --- | --- | --- |
| `exit`, `refund`, `refundBatch` | ETH to the token holder | Solady `forceSafeTransferETH`: 100k gas stipend, then a forced send if the receiver reverts. State is final before the call. Guarded by `nonReentrant` |
| `claimFee` | ETH to the fee recipient | Same forced transfer. Guarded |
| `claim` | ETH to the payout address | Plain transfer that reverts on failure. The artist can change the payout address. Guarded |
| `tokenURI`, `contractURI` | Static call to the renderer | View only. A hostile or broken renderer can only break metadata |

`mint`, `remint` and `mintPublic` use `_mint`, not `_safeMint`, so they make no callback. `finalize` makes no external call at all: the fee is booked, not sent.

Functions without `nonReentrant` are the ones that send no ETH: `finalize`, `lastCall`, `openPublic`, the art and role setters, `note`, and the inherited ERC721 transfers and approvals. A callback can therefore transfer other tokens mid payout. That is safe because a transfer changes no ledger value, and there is a test for it.

## The one argument that carries the money

`held` is the early escrow. The artist's claim is `held - liveEarly * exitValue()`. This must never underflow and must never let the artist take what a holder could still exit for. The argument:

1. At a successful finalize, `held = sold * (advance + locked)`, and `exitValue() = locked`. So `held >= liveEarly * exitValue()`
2. `exitValue()` only falls with time, so the inequality survives the clock
3. `exit` removes one live copy and exactly `exitValue()` from `held`
4. `remint` adds one live copy and `price - fee = advance + locked`, which is at least `exitValue()`
5. `claim` sets `held` to exactly `liveEarly * exitValue()`
6. Nothing else writes `held` after finalize. Public sale money goes to `publicProceeds`

Before finalize and after a failed raise, `held == earlyPrice * liveEarly` and the artist's claim is zero.

## Invariants

Each is checked after every step of random action sequences, against an independent ledger kept by the test handler.

1. While funded, `held >= liveEarly * exitValue()`. Otherwise `held == earlyPrice * liveEarly`. The balance always equals `held + publicProceeds + feeOwed`
2. Early ETH in equals artist claims from escrow plus fees plus holder payouts plus `held`, to the wei
3. `exitValue()` is one number for every early copy, never rises, never exceeds `lockedPerToken`, and is zero outside the stream
4. A token pays out once, only by being burned. A transfer changes no ledger value
5. Live supply never exceeds `cap`. Live early copies never exceed early copies sold. The public price is never below the floor
6. `streamEnd` moves at most once, only earlier
7. After the end, everything in `held` is claimable. Nothing strands
8. A failed raise pays the artist and the fee recipient nothing, ever
9. Public proceeds never count toward holder claims
10. No term changes after deploy (all terms are `immutable`, except `cap` in uncapped mode, written once at finalize)

## What was run

All numbers are from the session that built this, on the branch head.

| Check | Result |
| --- | --- |
| Unit, fixture, reentrancy, renderer and deploy tests | 115 tests, all pass |
| Fixtures A and B from issue #448 | Every row matches the independent Python model to the wei |
| Invariant suites, default profile | 5 suites, 10 invariants each, all pass |
| Invariant suites, deep profile (512 runs, depth 100, fail on revert) | 2.56 million handler calls, zero reverts, zero failures |
| Coverage of `Premint.sol` and `PremintRenderer.sol`, unit tests only | 100% lines, statements, branches and functions |
| Mutation run | 216 targeted mutants, 216 killed, none failed to compile. A first pass killed 211 of 214: two survivors were guards that could never change a result and were removed, the third was an untested renderer branch that now has a test |
| Real node lifecycle through the deploy script (Anvil) | Pass |
| Slither 0.11.5 | No high findings. 3 medium, all reviewed below |
| The repository's full `forge test` | No failures under Foundry 1.11.0, the CI toolchain (5 fork tests skipped). See the note below for 1.3.5 |
| CI on the draft pull request | Green, including the Premint node lifecycle and deep invariant steps added on this branch |

The five invariant suites differ in terms: the issue fixture already funded; the same fixture from an open window; an uncapped window with no fee, zero notice, a 7919 second stream and an awkward price; an edition that is entirely early with a wallet limit, a 2.5% fee on a 10,001 wei price and a notice longer than the stream; and a raise that fails.

Under Foundry 1.3.5 one unrelated suite, `test/surface/reference/PooledBacked.t.sol`, fails in `setUp` on an address prediction. It fails the same way on `main` with that version and passes under 1.11.0. Premint does not touch it.

### Gas, for orientation

| Call | Gas |
| --- | --- |
| Deploy `Premint` | about 3.53 million |
| `mint(1)` | about 118k |
| `finalize`, success | about 83k |
| `exit` | about 54k |
| `remint` | about 123k |
| `claim` | about 50k |
| `mintPublic(1)` | about 119k |

No gas optimization pass was done. The numbers are from the unit tests.

### Slither findings and dispositions

| Finding | Where | Disposition |
| --- | --- | --- |
| Medium, strict equality | `exit`: `amount == 0` | Intended. It is a zero check on a computed value, not a balance comparison |
| Medium, strict equality | `claim`: `amount == 0` | Same |
| Medium, unused return | Renderer `tokenURI` calls `token.ownerOf(id)` | Intended. The call is an existence check that reverts for a missing token |
| Low, timestamp | Window, stream and notice comparisons | By design. A validator's few seconds of drift move an exit value by a few seconds of stream |
| Low, missing zero check | `setRenderer`, `transferArtist` | Intended. Zero means the onchain fallback, and cancel the handover |

### What was not done

* No outside review of any kind
* No testnet or mainnet deployment
* No symbolic proofs. The repository has a Halmos job for Surface V2 and nothing equivalent was written here
* No frontend, indexer or ABI export work. `packages/abi` and the generated docs do not know about Premint
* Slither is not wired into CI for Premint. The repository's static job filters to Surface V2 and pins its accepted findings by id. The run above was manual

## Found and fixed while building

Recorded so a reviewer can see which classes of mistake already turned up.

| Found by | Problem | Fix |
| --- | --- | --- |
| Self review of `finalize` | An unbounded `streamLength` could overflow the stream end, so `finalize` would revert forever. A raise that cannot finalize can never refund | Window and stream bounded to 100 years, price to uint128 |
| Walking every accepted set of terms through `finalize` | In uncapped mode an unbounded `publicAllotment` could overflow the cap at finalize, with the same result | Allotment bounded to uint128 |
| Self review of `lastCall` | A very large `noticeLength` overflowed a uint64 addition and made `lastCall` revert | The sum is done in uint256 |
| Mutation run | Two guards in `exitValue` and `openSpots` could never change a result, because `streamEnd` is zero until a successful finalize | Removed, with a comment and a test |
| Mutation run | The renderer's image only branch of `published` had no test | Test added |
| CI | The node lifecycle script assumed an unpinned block keeps the previous timestamp. Foundry 1.11 advances it | Every time sensitive block is pinned |

## Known limits and accepted risks

These are properties of the design, not bugs. Each is a decision recorded in issue #448.

* Delivery is trust. The contract cannot tell whether an artwork was published
* `noticeLength` has no minimum. With zero, `lastCall` closes exits in the same block and the artist takes the remainder. A holder watching the mempool can exit first, and the artist can use a private relay. The term is visible before anyone mints
* An artist can mint their own early copies to reach `minCopies`. It costs them the fee, and the copies are visible onchain
* `maxPerAddress` is per address
* The public price is set once when the sale opens and cannot be changed afterwards
* `minPublicPrice` is not required to be at or above `earlyPrice`
* With remints or exits, token ids can exceed `cap`. `cap` bounds live supply, not ids
* `exit` is holder only. An approved operator cannot exit on a holder's behalf, so a token held by a contract can only exit if that contract can make the call
* There is no way for the artist to give up the role. Losing the artist key freezes art changes, the public sale and `lastCall`. It does not freeze money: `claim` is permissionless and exits keep working
* ETH forced into the contract outside its functions is not tracked and cannot be withdrawn
* A token frozen onto a renderer that still has setters is not permanent. The token cannot check this
* The forced ETH transfer relies on a contract that self destructs in its creation transaction, which is how Solady implements it today

## Where a reviewer's time is best spent

1. The six step argument above. Try to break step 4 or find a seventh write to `held`
2. Rounding in `exitValue()` at the edges: the first and last second, a one wei locked part, a stream of a few seconds
3. `lastCall` and `streamEnd`: any path where the end moves later, moves twice, or where an exit pays after it
4. The early versus public split by id: any path that mints an early copy at or above `firstPublicId`, or a public copy below it
5. `refundBatch`: effects and payouts interleave inside the loop under one reentrancy lock
6. Constructor validation: any accepted set of terms under which `finalize` can revert, since a raise that cannot finalize can never refund

## Relation to FundingWorks

The mechanism follows FundingWorks v1 by TokenWorks as deployed in the Founding Patron campaign (`ripe0x/funding-works-ripe`, MIT). No code was copied. The holder side math is the same: the same refund formula, the same threshold and failed raise behaviour, the same remint split.

| Founding Patron | Premint |
| --- | --- |
| Transfers locked behind an operator allowlist with epochs | Transfers free from mint |
| Stream pushed to the creator inside every burn and remint, tracked by a checkpoint | Artist pulls a residual. No checkpoint and no settle ordering |
| Fee pushed at finalize and remint | Fee booked and pulled |
| Rounding dust swept after the stream | No dust. The residual absorbs it |
| No delivery event | `lastCall` with a notice, a public sale, and an art lifecycle that never moves money |
| Allowlist mint, pause, surrender, redemption contracts, mutable name and description | Removed |
| Supply open ended, raise measured in wei | Edition cap, raise measured in copies |

## Decisions still open for the owner

* The fee: who receives it and at what rate. The contract supports any recipient and rate, including none
* The royalty rate for the first real project
* Whether the public price should be adjustable after the sale opens, above the floor
* Whether `minPublicPrice` should be required to be at least `earlyPrice`
