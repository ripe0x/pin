# PND Premint: reviewer brief

For an outside reviewer picking this up cold. What it is and why it is built this way is in [pnd-premint.md](pnd-premint.md). This file is scope, trust boundaries, what has been checked, and what has not.

The design had one outside read, the contract review on pull request #449, which found five issues in what the artist and collector can rely on. All five are fixed in this revision and listed under "Found in review" below. That review reproduced the fixture arithmetic and did not rerun the tests or audit the code. No one outside the session that wrote the code has audited it. Treat every claim below as the author's, to be verified.

The target is a production v1 that artists use with real funds. It is not there yet: see "Before mainnet".

## Scope

| File | Lines | nSLOC |
| --- | --- | --- |
| `contracts/src/premint/Premint.sol` | 644 | 379 |
| `contracts/src/premint/PremintRenderer.sol` | 151 | 95 |
| `contracts/src/premint/interfaces/IPremint.sol` | 114 | 80 |
| `contracts/src/premint/interfaces/IPremintRenderer.sol` | 11 | 5 |
| `contracts/script/DeployPremint.s.sol` | 168 | 113 |

The deploy script is in scope for input handling only: it turns environment values into immutable terms, so a parsing mistake becomes a permanent term. Out of scope: tests and everything else in the repository. Premint imports nothing from Surface.

Build: solc 0.8.24, optimizer 200 runs, no via IR (the repository default profile). Dependencies: OpenZeppelin Contracts 5.1.0 (`ERC721`, `ReentrancyGuard`, `IERC2981`), Solady 0.1.26 (`SafeTransferLib`, `LibString`, `Base64`). Runtime size: Premint 16,138 bytes, renderer 5,652 bytes, against the 24,576 byte limit.

Deployment model: one `Premint` per project, deployed directly. No proxy, no clone, no factory, no initializer.

## Roles

| Role | Can | Cannot |
| --- | --- | --- |
| Deployer | Choose the terms, the named artist and the initial payout address | Anything after the constructor. The deployer holds no role, cannot activate, and cannot make the contract accept ETH |
| Artist | `activate` once, point the renderer, freeze the pointer, open the public sale once at or above the floor, call `lastCall` once, post notes, change the payout address, hand the role over in two steps | Change any term, mint for free, move a holder's token, touch `held` except through `claim`, extend the stream, close exits with less than `MIN_NOTICE` of warning, price the public sale below the early price, reopen remint, pause anything |
| Holder of an early copy | `exit` while streaming, `refund` after a failed raise, transfer freely | Exit a public copy, exit after the stream ends |
| Anyone | `mint`, `remint`, `mintPublic`, `finalize`, `claim` (pays the payout address), `claimFee` (pays the fee recipient), `refundBatch` (pays current owners) | Redirect any payout |
| Fee recipient | Receive the fee: a fixed share of every primary sale, early, remint and public, at most 10% | Anything else. The recipient and the rate are immutable |

There is no owner beyond the artist, no pause, no rescue and no upgrade.

## What each side can rely on

The review's frame, and the right one for this contract: not "is the ledger correct" but "what was promised at mint, and can it be taken back".

| Promise at mint | Mechanism | Where to attack it |
| --- | --- | --- |
| The named artist consented | `mint` and `finalize` revert with `NotActivated` until the artist calls `activate` | Any path that puts ETH in, or sets `finalized`, while `windowEnd == 0` |
| The window is its full length | `activate` sets the start to the later of the scheduled start and now | Any path to a window shorter than `windowLength`, or a second activation |
| Exits cannot close without warning | Constructor rejects `noticeLength < MIN_NOTICE` (7 days). `lastCall` sets the end to now plus the notice, only if earlier | Any path where `streamEnd` moves to less than `noticeLength` after a `lastCall`, or moves without one |
| The public sale does not undercut early collectors | Constructor rejects `minPublicPrice < earlyPrice`. `openPublic` rejects a price below the floor | Any public mint below `earlyPrice` |
| The artist cannot take what holders can exit for | The residual ledger, below | The six step argument |

Not promised, and documented as such: the full nominal stream. The artist can call `lastCall` in the block of finalize. Holders then have exactly `noticeLength` on the unchanged curve. `earliestEnd()` exposes that date.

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
6. Nothing else writes `held` after finalize. Public sale money is split between `publicProceeds` and `feeOwed` and never enters `held`

Before finalize and after a failed raise, `held == earlyPrice * liveEarly` and the artist's claim is zero.

## Invariants

Each is checked after every step of random action sequences, against an independent ledger kept by the test handler.

1. While funded, `held >= liveEarly * exitValue()`. Otherwise `held == earlyPrice * liveEarly`. The balance always equals `held + publicProceeds + feeOwed`
2. Early ETH in equals artist claims from escrow plus early fees plus holder payouts plus `held`, to the wei. Public ETH in equals artist claims from the public sale plus public fees plus `publicProceeds`. Every fee booked is either still in `feeOwed` or was paid to the fee recipient
3. `exitValue()` is one number for every early copy, never rises, never exceeds `lockedPerToken`, and is zero outside the stream
4. A token pays out once, only by being burned. A transfer changes no ledger value
5. Live supply never exceeds `cap`. Live early copies never exceed early copies sold. The public price is never below the floor
6. `streamEnd` moves at most once, only earlier
7. After the end, everything in `held` is claimable. Nothing strands
8. A failed raise pays the artist and the fee recipient nothing, ever
9. Public proceeds never count toward holder claims. The fee per public copy is exactly the public price times the fee rate, rounded down, and zero until the sale opens
10. No term changes after deploy (all terms are `immutable`, except `cap` in uncapped mode, written once at finalize)
11. Before the artist activates, the contract holds no ETH, has minted nothing and is not finalized, and every attempt by a stranger or by the artist to mint, finalize or send bare ETH fails. Once activated, the window is exactly `windowLength` long and does not open before the scheduled start

## What was run

All numbers are from the session that built this, on the revision that answers the review. Commands run from `contracts/`. Two toolchains: Foundry 1.11.0, which CI uses, and 1.3.5 locally. They count invariant tests differently: 1.3.5 runs one campaign per invariant, 1.11.0 runs one campaign per suite and checks every invariant after each call.

| Check | Command | Result |
| --- | --- | --- |
| Unit, activation, fixture, reentrancy, renderer and deploy tests | `forge test --match-path 'test/premint/**'` | 162 tests, all pass |
| Fixtures A and B from issue #448 | same, plus `python3 -I test/premint/reference/gen_fixtures.py` | Every row matches the independent Python model to the wei |
| Invariant suites, default profile | same | 6 suites, 11 invariants each, all pass |
| Invariant suites, deep profile (512 runs, depth 100, fail on revert) | `FOUNDRY_PROFILE=invariant FOUNDRY_INVARIANT_FAIL_ON_REVERT=true forge test --match-path 'test/premint/invariants/*'` | 3.38 million handler calls locally under 1.3.5 (66 campaigns), zero reverts, zero failures. 307,200 calls under 1.11.0 in CI, zero reverts |
| Coverage of `Premint.sol` and `PremintRenderer.sol`, unit tests only | `forge coverage --match-path 'test/premint/*.t.sol' --report summary` | 100% lines, statements, branches and functions. Deploy script: 97% lines, the untested part is the CLI entry `run()`, which the node lifecycle exercises |
| Mutation run | `python3 -I script/test/mutate-premint.py .` | 260 targeted mutants, 260 killed, none failed to compile. 252 edit the contracts and 8 edit the deploy script |
| Real node lifecycle through the deploy script (Anvil) | `bash script/test/e2e-premint-anvil.sh` | Pass under both toolchains. Deploys as a third party, proves bad input sends nothing, then the artist activates |
| ABI export | `bash script/premint-abi.sh` | Same sha256 under both toolchains |
| Slither 0.11.5 | `slither src/premint --filter-paths lib/` | No high findings. 5 medium, all reviewed below |
| The repository's full `forge test` | `forge test` | 830 pass, 0 fail, 5 fork tests skipped, under Foundry 1.11.0 in CI |
| CI on the draft pull request | | Green on the pull request head, including the Premint node lifecycle and deep invariant steps |

The six invariant suites differ in terms: the issue fixture already funded; the same fixture from an open window; a project that starts before the artist has activated, with a scheduled start two days out; an uncapped window with no fee, the shortest notice allowed, an odd stream length and an awkward price; an edition that is entirely early with a wallet limit, a 2.5% fee on a 10,001 wei price and a notice longer than the stream; and a raise that fails.

Skipped or weaker than it sounds:

* The mutants are a hand written list, not the output of a general mutation tool. They cover the checks and ledger writes the author thought of
* The mutation run was done locally in two halves on copies of the tree. CI runs it only in the scheduled job, which has not fired on this branch
* No symbolic proofs
* Slither was run by hand. It is not wired into CI for Premint
* The author of the contract also wrote every test, the reference model and the mutant list

Under Foundry 1.3.5 one unrelated suite, `test/surface/reference/PooledBacked.t.sol`, fails in `setUp` on an address prediction. It fails the same way on `main` with that version and passes under 1.11.0. Premint does not touch it.

### Gas, for orientation

| Call | Gas |
| --- | --- |
| Deploy `Premint` | about 3.74 million |
| Deploy `PremintRenderer` | about 1.28 million |
| `activate` | about 56k |
| `mint(1)` | about 120k |
| `finalize`, success | about 82k |
| `exit` | about 52k |
| `remint` | about 121k |
| `claim` | about 50k |
| `mintPublic(1)` | about 160k for the first one, which writes the fee and the proceeds to empty slots. Less after |

No gas optimization pass was done. The numbers are from the unit tests.

### Slither findings and dispositions

| Finding | Where | Disposition |
| --- | --- | --- |
| Medium, strict equality | `exit`: `amount == 0` | Intended. It is a zero check on a computed value, not a balance comparison |
| Medium, strict equality | `claim`: `amount == 0` | Same |
| Medium, strict equality | `finalize` and `state`: `windowEnd == 0` | Intended. It is the "not activated" signal. `windowEnd` is written once, by `activate`, to a start plus a nonzero length |
| Medium, unused return | Renderer `tokenURI` calls `token.ownerOf(id)` | Intended. The call is an existence check that reverts for a missing token |
| Low, timestamp | Window, stream and notice comparisons | By design. A validator's few seconds of drift move an exit value by a few seconds of stream |
| Low, missing zero check | `setRenderer`, `transferArtist` | Intended. Zero means the onchain fallback, and cancel the handover |

### What was not done

* No independent audit
* No testnet or mainnet deployment
* No symbolic proofs. The repository has a Halmos job for Surface V2 and nothing equivalent was written here
* No frontend or indexer work. `packages/abi` and the generated docs do not know about Premint. `script/premint-abi.sh` exports the ABIs reproducibly for whoever wires that up
* Slither is not wired into CI for Premint. The repository's static job filters to Surface V2 and pins its accepted findings by id. The run above was manual

## Found in review

The contract review on pull request #449, at commit `ebe50f9`. Each was a real gap in what a participant could rely on. None was a ledger error.

| Finding | What was wrong | Fix |
| --- | --- | --- |
| No artist consent | Anyone could deploy a project naming a real artist, with their own payout address, and it accepted ETH with no action from that artist | `activate()`, artist only, once. `mint` and `finalize` revert before it. A late activation opens a full window. The deploy script never activates |
| The exit window was not a commitment | `lastCall` could be called in the block of finalize, and `noticeLength` could be zero. In fixture B that moved 0.582 ETH to the artist at once instead of 0.24 | `MIN_NOTICE` of 7 days, enforced in the constructor. `earliestEnd()` view. The deploy script requires the notice and has no default |
| The early price was not protected | `minPublicPrice` could be below `earlyPrice` | Constructor requires `minPublicPrice >= earlyPrice` |
| Permanence was ambiguous | `freeze` fixed a pointer and `lock` fixed the stock renderer's inputs, under names that suggested either was final. The pointer could be frozen onto an address with no code. Clearing the artwork erased any sign it had been published | `freezeRenderer` and `lockArtwork`, with `rendererFrozen` and `artworkLocked`. `freezeRenderer` needs code at the renderer. `lockArtwork` needs an artwork. `firstPublishedAt` is set once and never cleared |
| Deploy input could wrap | The script cast environment values to uint64 and uint16 before validation. An advance of 69536 bps deployed as 4000 | Checked casts that revert. Tests run the real environment parsing. The script prints the resolved terms before sending and verifies the deployed state after |

Also fixed: a compiled Python file was tracked under `test/premint/reference/__pycache__`. It is removed and ignored.

## Changed after the review, at the owner's request

Not a finding. A product decision, made after the review.

| Change | Why | How |
| --- | --- | --- |
| The fee now applies to the public sale too | A fee on early copies only was easy to avoid: an early limit of one copy and a large cap paid a fee on one copy. It also meant the fee recipient earned on the raise and not on the project | `openPublic` fixes `publicFeePerToken` at the project's rate. `mintPublic` books it in `feeOwed` and credits the rest to `publicProceeds`. Holder escrow is untouched |
| The fee rate is capped | The deployer chooses the rate | Constructor rejects `feeBps` above `MAX_FEE_BPS`, 10% |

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
| Mutation run, this revision | A `lastCalled` check in the new `earliestEnd` view could never change its result, because after `lastCall` the end is already at most the call time plus the notice | Removed, with a comment |
| Deep invariant run, this revision | The test handler tried to mint between activation and a scheduled start, which the contract rightly refuses. A harness bug, not a contract bug. The CI seed did not reach it. The longer local run did | The handler waits for the window |

## Known limits and accepted risks

These are properties of the design, not bugs. Each is a decision recorded in issue #448.

* Delivery is trust. The contract cannot tell whether an artwork was published
* The stream length is nominal. The artist can call `lastCall` at any time after finalize, including at once, and holders then have `noticeLength` to exit, at least 7 days. A project should be read by both numbers
* Activation proves the artist accepted the terms, payout and renderer that were in place. It does not prove the terms are good, and the artist can change the payout and the renderer afterwards
* `activate()` takes no arguments. The artist's wallet shows a bare call, so reviewing the terms first is on the artist and the interface. The `Activated` event records the payout and renderer in force
* An artist can mint their own early copies to reach `minCopies`. It costs them the fee, and the copies are visible onchain
* `maxPerAddress` is per address
* The public price is set once when the sale opens and cannot be changed afterwards. It is at or above the floor, and the floor is at or above the early price
* The public sale can open before the artwork is published. Opening it closes remint and leaves exits untouched
* The fee is earned on funding, not delivery. It is booked as money comes in, never streams, and is not returned when a holder exits
* The fee covers sales through this contract only. An artist can set the cap equal to the early limit and sell further copies from another contract
* With remints or exits, token ids can exceed `cap`. `cap` bounds live supply, not ids
* `exit` is holder only. An approved operator cannot exit on a holder's behalf, so a token held by a contract can only exit if that contract can make the call
* There is no way for the artist to give up the role. Losing the artist key freezes art changes, the public sale and `lastCall`. It does not freeze money: `claim` is permissionless and exits keep working
* ETH forced into the contract outside its functions is not tracked and cannot be withdrawn
* `freezeRenderer` fixes which contract answers, not what it answers. A token frozen onto a renderer that still has setters is not permanent, and the token cannot check this. With the stock renderer, permanence needs `lockArtwork` too, and then holds only as far as the media URIs are themselves permanent
* The stock renderer can return to the project card if the artist clears both media fields before `lockArtwork`. `firstPublishedAt` still records the first publication
* The forced ETH transfer relies on a contract that self destructs in its creation transaction, which is how Solady implements it today

## Where a reviewer's time is best spent

1. The six step argument above. Try to break step 4 or find a seventh write to `held`
2. Rounding in `exitValue()` at the edges: the first and last second, a one wei locked part, a stream of a few seconds
3. `lastCall` and `streamEnd`: any path where the end moves later, moves twice, or where an exit pays after it
4. The early versus public split by id: any path that mints an early copy at or above `firstPublicId`, or a public copy below it
5. `refundBatch`: effects and payouts interleave inside the loop under one reentrancy lock
6. Constructor validation: any accepted set of terms under which `finalize` can revert, since a raise that cannot finalize can never refund
7. Activation: `windowEnd == 0` is the only "not activated" signal. Look for any write to `windowEnd` outside `activate`, and any state reachable before it
8. The deploy script's parsing: any environment value that ends up as a different term than was written
9. The public sale split: any public mint where `publicProceeds` plus the booked fee differs from the payment, or where the fee exceeds the rate

## Relation to FundingWorks

The mechanism follows FundingWorks v1 by TokenWorks as deployed in the Founding Patron campaign (`ripe0x/funding-works-ripe`, MIT). No code was copied. The holder side math is the same: the same refund formula, the same threshold and failed raise behaviour, the same remint split.

| Founding Patron | Premint |
| --- | --- |
| Transfers locked behind an operator allowlist with epochs | Transfers free from mint |
| Stream pushed to the creator inside every burn and remint, tracked by a checkpoint | Artist pulls a residual. No checkpoint and no settle ordering |
| Fee pushed at finalize and remint | Fee booked and pulled |
| Rounding dust swept after the stream | No dust. The residual absorbs it |
| No delivery event | `lastCall` with a notice of at least 7 days, a public sale, and an art lifecycle that never moves money |
| The creator deploys | Anyone can deploy. The artist must activate |
| Allowlist mint, pause, surrender, redemption contracts, mutable name and description | Removed |
| Supply open ended, raise measured in wei | Edition cap, raise measured in copies |

## Before mainnet

Not done, and required before real funds:

1. A Sepolia rehearsal of the whole lifecycle with a deployer, an artist, a payout address, a fee recipient and a collector that are all different wallets. The local node run already uses a separate deployer
2. An independent review of the release candidate commit
3. The owner's explicit confirmation of the fee recipient, the fee rate and the royalty rate

No live deployment has been made or requested.

## Decisions still open for the owner

* The fee: who receives it and at what rate. The contract supports any recipient and any rate from zero to 10%. The author's suggestion for a first project is 3%, the rate Founding Patron paid for the same mechanism
* The royalty rate for the first real project
* The notice floor. It is 7 days, one constant, `MIN_NOTICE`. The review called 7 a recommendation, not a settled number
* Whether the public price should be adjustable after the sale opens. Today it is set once, at or above the floor
* Whether `activate` should take the expected payout address as an argument, so the artist's signature commits to it. Today it takes none and emits the payout in its event
