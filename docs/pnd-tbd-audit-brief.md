# TBD: reviewer brief

TBD is the product's name, not a placeholder. Earlier revisions, the branch and the pull request history call it Premint. The rename changed names only: the compiled runtime code of all three contracts is the same before and after, apart from the metadata hash.

For an outside reviewer picking this up cold. What it is and why it is built this way is in [pnd-tbd.md](pnd-tbd.md). This file is scope, trust boundaries, what has been checked, and what has not.

The design had one outside read, the contract review on pull request #449, which found five issues in what the artist and collector can rely on. All five are fixed in this revision and listed under "Found in review" below. That review reproduced the fixture arithmetic and did not rerun the tests or audit the code. No one outside the session that wrote the code has audited it. Treat every claim below as the author's, to be verified.

Four things were added after that review and after the factory, at the owner's request, and have had no outside read at all: the recipient forms of every mint path, the draft ERC-8060 value interface with its `burn`, a public price the artist can move, and a payout address named by the artist in `activate`. They are listed under "Changed after the review" and each has its own row in the tables below.

A fifth change came after those, also at the owner's request. `lastCall` and its notice term are gone. The artist says the work is done with `complete()`, available from the moment the raise is funded, and exits stay open for the project's exit grace after it. The grace is a term, `exitGrace`, written once at creation. The factory sets it, the way it sets the fee: three days as launched, and the factory owner can change the value for projects created later, from zero up to `MAX_EXIT_GRACE` (30 days). There is no floor, by the owner's decision: at zero, `complete` ends exits in its own block. A project that exists keeps its grace for good. This brief says three days throughout, meaning the launch value. Two other shapes were built and checked on the way, and both were removed at the owner's decision: a guaranteed exit window before `complete` could be called, and `complete` with no grace at all. So the review's second finding, that the exit window was not a commitment, is closed again, with a shorter commitment than the review's own fix: three days where that fix had seven, and set by the factory where that fix let each creator choose. But the code itself promises no minimum. The commitment is the factory's setting, which a holder reads on the project as `exitGrace()` before buying, and which can never change for that project. A factory owner who set zero would make the review's finding true again for projects created after. A reviewer should confirm the contract does exactly that and no more, and should say so if they think three days is too short.

The target is a production v1 that artists use with real funds. It is not there yet: see "Before mainnet".

## Scope

| File | Lines | nSLOC |
| --- | --- | --- |
| `contracts/src/tbd/TBD.sol` | 763 | 435 |
| `contracts/src/tbd/TBDFactory.sol` | 197 | 109 |
| `contracts/src/tbd/TBDRenderer.sol` | 160 | 99 |
| `contracts/src/tbd/interfaces/ITBD.sol` | 120 | 81 |
| `contracts/src/tbd/interfaces/ITBDRenderer.sol` | 11 | 5 |
| `contracts/src/tbd/interfaces/IERC721Value.sol` | 18 | 5 |
| `contracts/script/DeployTBD.s.sol` | 172 | 116 |
| `contracts/script/DeployTBDFactory.s.sol` | 93 | 65 |

`contracts/script/deploy-tbd.sh` is the shell wrapper that runs the factory script on a named chain and writes the deploy record. It holds no logic the contracts depend on. The two deploy scripts are in scope for input handling only: they turn environment values into terms and settings that cannot be changed afterwards, so a parsing mistake becomes permanent. Out of scope: tests and everything else in the repository. TBD imports nothing from Surface.

Build: solc 0.8.24, optimizer 200 runs, no via IR (the repository default profile). Dependencies: OpenZeppelin Contracts 5.1.0 (`Clones`, `Initializable`, `Ownable2Step`, `IERC2981`), OpenZeppelin Contracts Upgradeable 5.1.0 (`ERC721Upgradeable`, `ReentrancyGuardUpgradeable`, used for the initializer pattern only), Solady 0.1.26 (`SafeTransferLib`, `LibString`, `Base64`). Runtime size: TBD 19,008 bytes, renderer 5,887 bytes, factory 4,222 bytes, against the 24,576 byte limit.

Deployment model: one shared `TBD` implementation, one shared `TBDRenderer` implementation, and one `TBDFactory`. Each project is a pair of EIP-1167 minimal proxy clones, created and initialized in one `create` call. A clone hard codes its implementation, so a project has no upgrade path. The factory owner can point the factory at a new implementation, which only projects created afterwards use.

What changed from the earlier revision and deserves a fresh look: terms used to be `immutable` and set in a constructor. They are now storage, written once in `initialize`. Nothing else writes them, and an invariant checks that after every call.

What changed in this revision: `Terms` lost its `payout` field and `activate` gained a `payout` argument. Each mint path was split into a caller form and a recipient form over one internal function. `exit` was split the same way so `burn` can share its paying half. `openPublic` and the new `setPublicPrice` share one internal price setter. The token now advertises `IERC721Value`. `lastCall`, `noticeLength`, `MIN_NOTICE`, `lastCalled` and `earliestEnd` were removed. `complete` and `completedAt` were added. `streamEnd` is still written in exactly two places: `finalize`, and now `complete`. `Terms` gained `exitGrace`. The factory gained `exitGrace`, `setExitGrace` and a constructor argument for it, and `create` now requires the terms to name the factory's current grace, as it already did for the fee.

## Roles

| Role | Can | Cannot |
| --- | --- | --- |
| Factory owner | For projects created from now on: choose the implementation they are cloned from, set the fee recipient and rate (at most 10%), set the exit grace (0 to 30 days), pause creation. Hand the role over in two steps | Anything at all in a project that exists: its code, its terms, its fee, its exit grace, its money, its artist. The factory holds no role in any project |
| Creator | Choose the terms and the named artist, and pay for the `create` call | Choose the fee or the payout address. Anything after `create`. The creator holds no role, cannot activate, and cannot make the project accept ETH |
| Artist | `activate` once and name the payout address there, point the renderer, freeze the pointer, open the public sale once at or above the floor, move the public price while the sale is open and never below the floor, call `complete` once, at any time after the raise is funded, which ends exits three days later, post notes, change the payout address, hand the role over in two steps | Change any term, mint for free, move a holder's token, touch `held` except through `claim`, extend the stream, price the public sale below the floor at any time, reprice a copy already sold, reopen remint, pause anything |
| Holder of an early copy | `exit` or `burn` while streaming, `refund` or `burn` after a failed raise, transfer freely | Be paid anything for a public copy, or for any copy after the stream ends. Burn during the raise |
| Holder of any copy | `burn` it once the raise is settled. It pays exactly `valueOf`, which can be zero | Burn a copy they do not own, even with approval |
| Anyone | `mint`, `remint`, `mintPublic` and their recipient forms, `finalize`, `claim` (pays the payout address), `claimFee` (pays the fee recipient), `refundBatch` (pays current owners) | Redirect any payout. Mint a copy to someone without paying its full price |
| Fee recipient | Receive the fee: a fixed share of every primary sale, early, remint and public, at most 10% | Anything else. A project's recipient and rate are fixed when it is created |

A project has no owner beyond the artist, no pause, no rescue and no upgrade. The factory has an owner, a pause on creation, and nothing that touches a project.

## The factory and the upgrade path

| Question | Answer | Where to attack it |
| --- | --- | --- |
| Can a live project's code change? | No. Its bytecode is the 45 byte EIP-1167 proxy with the implementation address inlined. No admin slot, no beacon, no upgrade function | Any `delegatecall` or `selfdestruct` reachable in the implementation. There is none |
| Can the implementation be taken over? | No. Its constructor calls `_disableInitializers()` | Any way to initialize the implementation itself, or to initialize a clone twice |
| Can a clone be initialized by someone else first? | No. `create` clones and initializes in one transaction | Any path that leaves a clone uninitialized |
| Can someone take the address of another creator's project? | No. The CREATE2 salt is the caller plus that caller's nonce | A collision between callers, or across an implementation change |
| Can the fee be changed under a pending `create`? | The call reverts. The terms must carry the factory's current fee (`FeeMismatch`) | Any `create` that goes through at a fee other than the one in its own terms |
| What does a new implementation reach? | Projects created after `setImplementation`. `implementationOf(project)` is recorded at creation and never changes | Any write to `implementationOf` other than in `create` |

The trust this adds: the factory owner chooses the code that future projects run, and an artist or collector cannot realistically review bytecode. They rely on `implementationOf` pointing at a reviewed implementation. By the project owner's decision the factory owner is a single address, ripe0x.eth, with no timelock. So the reach of that key is the thing to weigh: if it were lost or stolen, new projects could be pointed at hostile code or a different fee recipient from the next `create` on. No project that already exists could be touched.

Storage layout: OpenZeppelin's upgradeable bases keep their state in ERC-7201 namespaced slots, so TBD's own variables start at slot 0 and nothing overlaps. Because clones are never upgraded in place, layout compatibility between implementation versions does not matter.

## What each side can rely on

The review's frame, and the right one for this contract: not "is the ledger correct" but "what was promised at mint, and can it be taken back".

| Promise at mint | Mechanism | Where to attack it |
| --- | --- | --- |
| The named artist consented | `mint` and `finalize` revert with `NotActivated` until the artist calls `activate` | Any path that puts ETH in, or sets `finalized`, while `windowEnd == 0` |
| The window is its full length | `activate` sets the start to the later of the scheduled start and now | Any path to a window shorter than `windowLength`, or a second activation |
| Exits end only at the stream's end or three days after the artist's word | `streamEnd` is written in `finalize` and in `complete`. `complete` is artist only, once, funded projects only, and can only shorten the stream, to exactly the project's `exitGrace` after the call. `exitGrace` is written once, in `initialize`, at most 30 days, and may be zero | Any other write to `streamEnd`. Any caller but the artist ending exits. Any path where the end moves later or twice, or lands sooner than the project's grace after the call. Any write to `exitGrace` after `initialize` |
| Marking the work done never touches the art, and the art never ends exits | `complete` reads and writes no renderer state. No renderer or art call writes `streamEnd` | Any art call that changes money, or any way `complete` changes what a copy shows |
| The artist chose the payout address | `Terms` has no payout. `initialize` sets it to the artist. `activate(payout)` sets it, zero meaning the caller, who is the artist | Any way for the creator, the factory or its owner to set `payout`, or any ETH accepted before the artist has named it |
| The public sale does not undercut early collectors | `initialize` rejects `minPublicPrice < earlyPrice`. One internal setter writes `publicPrice`, from `openPublic` and from `setPublicPrice`, and rejects a price below the floor | Any public mint below `earlyPrice`. Any write to `publicPrice` that skips the floor check |
| Nobody pays a price they did not send | Every mint requires `msg.value` to equal the current price times the quantity | A public mint that succeeds at a price other than the one its sender paid per copy |
| A copy bought for someone is theirs | The recipient forms mint to, count against and emit the recipient. The payer gets no token and no right | Any path where the payer can exit, refund or burn a copy minted to someone else |
| `burn` pays exactly `valueOf` | `burn` computes the same value `valueOf` returns and routes to the refund or exit code, or destroys the copy when the value is zero | Any state where `burn` pays more or less than `valueOf`, pays for a public copy, or destroys a copy while its price is still unsettled |
| The artist cannot take what holders can exit for | The residual ledger, below | The six step argument |

Not promised, and documented as such: the full stream. The artist can call `complete` in the block the raise is funded. Promised: exits then stay open for three days on the unchanged curve, and until they end the artist can claim nothing a holder could still exit with. In fixture B terms the artist has the 0.24 advance through those three days, and 0.582 of 0.6 after them only if no holder left. The contract does not check that any work exists. A holder who does not act inside the three days is trusting the artist.

## External calls

| Where | Call | Notes |
| --- | --- | --- |
| `exit`, `burn`, `refund`, `refundBatch` | ETH to the token holder | Solady `forceSafeTransferETH`: 100k gas stipend, then a forced send if the receiver reverts. State is final before the call. Guarded by `nonReentrant` |
| `claimFee` | ETH to the fee recipient | Same forced transfer. Guarded |
| `claim` | ETH to the payout address | Plain transfer that reverts on failure. The artist can change the payout address. Guarded |
| `tokenURI`, `contractURI` | Static call to the renderer | View only. A hostile or broken renderer can only break metadata |

The factory's `create` calls `initialize` on the two clones it has just made, and nothing else. Neither initializer makes an external call.

`mint`, `remint`, `mintPublic` and their recipient forms use `_mint`, not `_safeMint`, so they make no callback, to the caller or to the recipient. `finalize` makes no external call at all: the fee is booked, not sent.

Functions without `nonReentrant` are the ones that send no ETH and take none: `finalize`, `complete`, `openPublic`, `setPublicPrice`, `activate`, the art and role setters, `note`, and the inherited ERC721 transfers and approvals. A callback can therefore transfer other tokens mid payout. That is safe because a transfer changes no ledger value, and there is a test for it.

## The one argument that carries the money

`held` is the early escrow. The artist's claim is `held - liveEarly * exitValue()`. This must never underflow and must never let the artist take what a holder could still exit for. The argument:

1. At a successful finalize, `held = sold * (advance + locked)`, and `exitValue() = locked`. So `held >= liveEarly * exitValue()`
2. `exitValue()` only falls with time, so the inequality survives the clock
3. `exit`, and a `burn` that pays, remove one live copy and exactly `exitValue()` from `held`. A `burn` for nothing removes a copy and nothing from `held`: either an early copy at a moment when `exitValue()` is zero, or a public copy, which never counted in `liveEarly`
4. `remint` adds one live copy and `price - fee = advance + locked`, which is at least `exitValue()`
5. `claim` sets `held` to exactly `liveEarly * exitValue()`
6. Nothing else writes `held` after finalize. Public sale money is split between `publicProceeds` and `feeOwed` and never enters `held`

Before finalize and after a failed raise, `held == earlyPrice * liveEarly` and the artist's claim is zero. `burn` is refused before finalize for this reason: a copy destroyed then would leave its price in `held` with no copy to refund it to. After a failed raise `burn` is `refund`.

## Invariants

Each is checked after every step of random action sequences, against an independent ledger kept by the test handler.

1. While funded, `held >= liveEarly * exitValue()`. Otherwise `held == earlyPrice * liveEarly`. The balance always equals `held + publicProceeds + feeOwed`
2. Early ETH in equals artist claims from escrow plus early fees plus holder payouts plus `held`, to the wei. Public ETH in equals artist claims from the public sale plus public fees plus `publicProceeds`. Every fee booked is either still in `feeOwed` or was paid to the fee recipient
3. `exitValue()` is one number for every early copy, never rises, never exceeds `lockedPerToken`, and is zero outside the stream
4. A token pays out once, only by being burned. A transfer changes no ledger value
5. Live supply never exceeds `cap`. Live early copies never exceed early copies sold. The public price is never below the floor, through any number of changes
6. `streamEnd` moves at most once, only earlier, and only when the artist completes: while `completedAt` is zero the end is exactly the stream's nominal end, and once it is set the end is exactly the sooner of the nominal end and one grace after `completedAt`, using the grace the project was created with. An unfunded project is never complete. The handler calls `complete` at any moment after funding, including the same block. The suites run graces of zero, 3 days, 7 days and 13 seconds, and 30 days on a 30 day stream, where `complete` can never move the end
7. After the end, everything in `held` is claimable. Nothing strands
8. A failed raise pays the artist and the fee recipient nothing, ever
9. Public proceeds never count toward holder claims. The fee per public copy is exactly the current public price times the fee rate, rounded down, and zero until the sale opens. The public price and that fee equal the model's after every call
10. No term changes after creation. Terms are storage, written once in `initialize`. Every term is compared with the terms the project was created with after every call. Only `cap` moves, once, in uncapped mode at a funded finalize
11. Before the artist activates, the contract holds no ETH, has minted nothing and is not finalized, the payout is the artist, and every attempt by a stranger or by the artist to mint, mint for someone else, finalize or send bare ETH fails. Once activated, the payout is the address the artist named, the window is exactly `windowLength` long and does not open before the scheduled start
12. The count kept for every address equals the copies minted to it, whoever paid, and never exceeds the wallet limit. The handler draws the payer and the recipient apart on every mint path
13. `burn` pays exactly `valueOf` in every state the run reaches, and nothing when that is zero. No copy is ever burned before the raise is settled. The handler burns early and public copies at random through the whole run

## What was run

The full mutation run, the deep invariant run, coverage, Slither and the market test in this table are from the revision before the exit grace lost its one day floor. They are being rerun on this revision and the table will be updated in the next commit. Rerun on this revision so far: the tests (267 unit tests and the six invariant suites at the default profile, all pass), the fixtures, the node lifecycle, the deploy script and rehearsal script tests, and the mutants that touch `complete` and the grace.

All numbers are from the session that built this. Commands run from `contracts/`. Two toolchains: Foundry 1.11.0, which CI uses, and 1.3.5 locally. They count invariant tests differently: 1.3.5 runs one campaign per invariant, 1.11.0 runs one campaign per suite and checks every invariant after each call.

| Check | Command | Result |
| --- | --- | --- |
| Unit, activation, factory, fixture, reentrancy, renderer, recipient, value, public price and deploy tests | `forge test --match-path 'test/tbd/**'` | 267 tests, all pass |
| Fixtures A and B from issue #448, and fixture C for the changes after it | same, plus `python3 -I test/tbd/reference/gen_fixtures.py` | Every row matches the independent Python model to the wei. A and B check the exit value two days into the grace. C burns a copy for value inside it |
| Invariant suites, default profile | same | 6 suites, 12 invariants each, all pass |
| Invariant suites, deep profile (512 runs, depth 100, fail on revert) | `FOUNDRY_PROFILE=invariant FOUNDRY_INVARIANT_FAIL_ON_REVERT=true forge test --match-path 'test/tbd/invariants/*'` | 3,686,400 handler calls locally under 1.3.5 (72 campaigns), zero reverts, zero failures. The handler burns copies of both kinds at random, moves the public price, draws the payer apart from the recipient on every mint, and calls `complete` at any moment after funding. The suites carry graces of zero, 3 days, 7 days and 13 seconds, and 30 days. CI runs the same profile under 1.11.0 |
| Coverage of `TBD.sol`, `TBDFactory.sol` and `TBDRenderer.sol`, unit tests only | `forge coverage --match-path 'test/tbd/*.t.sol' --report summary` | 100% lines, statements, branches and functions on all three. Deploy scripts: 96% and 95% lines. The untested parts are the CLI entries `run()`, which the node lifecycle exercises |
| Mutation run | `python3 -I script/test/mutate-tbd.py .` | 376 targeted mutants, 376 killed, none failed to compile, run in full on this revision. 283 edit the token, 27 the renderer, 49 the factory, 17 the deploy scripts. 370 were killed by the first test file tried, 6 by another unit suite, none needed the invariant suites. 43 of them touch `complete` or the exit grace: its bounds in the token and in the factory, a second either side, a grace that is not stored, not echoed, not owner only, or not read from the factory by the deploy script |
| Real node lifecycle through the factory and both deploy scripts (Anvil) | `bash script/test/e2e-tbd-anvil.sh` | Pass under both toolchains. Bad input sends nothing, including a missing, zero or oversized exit grace. A third party creates and cannot set the payout, the artist activates and names it, a copy is bought for someone else, the public price moves, copies are burned for value and for nothing, the artist completes and the exit value is read in the last second of the grace and the second after, the owner swaps the implementation, the fee and the exit grace, the first project keeps all three, and the next project carries the new ones |
| The deploy script, on a local node | `bash script/test/deploy-tbd-anvil.sh` | Pass under both toolchains. A dry run sends and writes nothing, refused settings leave no record, the record matches the receipts and keeps the keys already in the file, and mainnet takes no setting from the shell. Its mainnet branch guard and acknowledgement cannot be exercised on a local node |
| The Sepolia rehearsal script, on a local node | `bash script/test/tbd-rehearsal-anvil.sh` | Pass under both toolchains, 343 checks over two runs: no grace, as Sepolia runs it, and an hour's grace with time moved forward. Every step of `script/tbd-sepolia-rehearsal.sh` runs, the factory goes out through `deploy-tbd.sh`, the throwaway wallets sign from keystores, and steps are killed half way and run again without sending anything twice. It has not been run on Sepolia yet |
| ABI export | `bash script/tbd-abi.sh` | Same sha256 under both toolchains |
| Slither 0.11.5 | `slither src/tbd --filter-paths lib/` | No high findings. 6 medium, all reviewed below. Nothing above low on the factory or the initializers |
| A market that takes custody and enforces ERC2981 | Scratch test inside a clone of `ripe0x/market` at `d98aa17`, not in this repository | 6 of 6 pass under 1.11.0. A copy lists, sells, pays its royalty to the payout address and stays exitable by the buyer. A mint sold as a Market action through `mint` strands the copy in the action account. Through `mintTo` it reaches the beneficiary, who can then burn it for its value |
| The repository's full `forge test` | `forge test` | Passes with 0 failures under Foundry 1.11.0 in CI |
| CI on the draft pull request | | See the pull request for the status of its head commit |

The mutation run on this revision: all 376 mutants were run on the final source, in two halves on copies of the tree. The script tries one targeted test file first, in sparse compile mode, then every unit suite, then the invariant suites, so a full run takes about 20 minutes on two cores.

The six invariant suites differ in terms: the issue fixture already funded; the same fixture from an open window; a project created through a real factory that starts before the artist has activated, with a scheduled start two days out; an uncapped window with no fee, an odd stream length and an awkward price; an edition that is entirely early with a wallet limit, a 2.5% fee on a 10,001 wei price and a short stream; and a raise that fails.

Skipped or weaker than it sounds:

* The mutants are a hand written list, not the output of a general mutation tool. They cover the checks and ledger writes the author thought of
* The mutation run was done locally in two halves on copies of the tree. CI runs it only in the scheduled job, which has not fired on this branch
* The market check is one scratch test against one protocol at one commit. It lives outside this repository and is not rerun by CI
* No symbolic proofs
* Slither was run by hand. It is not wired into CI for TBD
* The author of the contracts also wrote every test, the reference model and the mutant list
* The clone and factory design, and the four changes after it, have had no outside read at all. The earlier contract review looked at the constructor based version

Under Foundry 1.3.5 one unrelated suite, `test/surface/reference/PooledBacked.t.sol`, fails in `setUp` on an address prediction. It fails the same way on `main` with that version and passes under 1.11.0. TBD does not touch it.

### Gas, for orientation

| Call | Gas |
| --- | --- |
| Deploy the `TBD` implementation, once | about 4.03 million |
| Deploy the `TBDRenderer` implementation, once | about 1.35 million |
| Deploy the factory, once | about 1.01 million |
| `create`, per project: token and renderer | about 650k |
| `activate(payout)` | about 51k |
| `mint(1)`, first mint of a project | about 168k |
| `mintTo(1, recipient)`, a later mint | about 103k |
| `finalize`, success | about 49k |
| `exit`, first of a project | about 64k |
| `burn`, paying | the same path as `exit` plus the routing, a few hundred gas |
| `burn`, for nothing | about 31k |
| `remintTo` | about 60k |
| `claim` | about 63k |
| `openPublic` | about 91k |
| `setPublicPrice` | about 24k |
| `mintPublic(2)`, first public mint | about 126k |

These are call costs read from test traces plus the 21,000 base. Inside a test much storage is already warm, so a real transaction will cost somewhat more. Creating a project used to cost about 5 million gas as two full contracts. As clones it costs about 650k, and each later call pays about 2,600 more for the proxy hop plus storage reads for terms that used to be inlined. No gas optimization pass was done.

### Slither findings and dispositions

| Finding | Where | Disposition |
| --- | --- | --- |
| Medium, strict equality | `exit`: `amount == 0` | Intended. It is a zero check on a computed value, not a balance comparison |
| Medium, strict equality | `claim`: `amount == 0` | Same |
| Medium, strict equality | `finalize`, `state` and the early mint: `windowEnd == 0` | Intended. It is the "not activated" signal. `windowEnd` is written once, by `activate`, to a start plus a nonzero length. Three findings. The early mint's was not listed before because the check sat in an external function |
| Medium, unused return | Renderer `tokenURI` calls `token.ownerOf(id)` | Intended. The call is an existence check that reverts for a missing token |
| Low, timestamp | Window and stream comparisons | By design. A validator's few seconds of drift move an exit value by a few seconds of stream |
| Low, missing zero check | `setRenderer`, `transferArtist`, the starting renderer in `initialize` | Intended. Zero means the onchain fallback, and cancel the handover |
| Low, missing zero check | `activate`: the resolved payout | False positive. A zero argument is replaced by the caller before it is stored |

### What was not done

* No independent audit
* No testnet or mainnet deployment
* No symbolic proofs. The repository has a Halmos job for Surface V2 and nothing equivalent was written here
* No frontend or indexer work. `packages/abi` and the generated docs do not know about TBD. `script/tbd-abi.sh` exports the ABIs reproducibly for whoever wires that up
* Slither is not wired into CI for TBD. The repository's static job filters to Surface V2 and pins its accepted findings by id. The run above was manual

## Found in review

The contract review on pull request #449, at commit `ebe50f9`. Each was a real gap in what a participant could rely on. None was a ledger error.

| Finding | What was wrong | Fix |
| --- | --- | --- |
| No artist consent | Anyone could deploy a project naming a real artist, with their own payout address, and it accepted ETH with no action from that artist | `activate()`, artist only, once. `mint` and `finalize` revert before it. A late activation opens a full window. The deploy script never activates |
| The exit window was not a commitment | `lastCall` could be called in the block of finalize, and `noticeLength` could be zero. In fixture B that moved 0.582 ETH to the artist at once instead of 0.24 | First fixed with `MIN_NOTICE` of 7 days. Now `complete()` always leaves `EXIT_GRACE` of 3 days, fixed in code. Called in the block of finalize it moves nothing: the artist has the 0.24 advance until the three days pass. A test pins the exact behavior |
| The early price was not protected | `minPublicPrice` could be below `earlyPrice` | Constructor requires `minPublicPrice >= earlyPrice` |
| Permanence was ambiguous | `freeze` fixed a pointer and `lock` fixed the stock renderer's inputs, under names that suggested either was final. The pointer could be frozen onto an address with no code. Clearing the artwork erased any sign it had been published | `freezeRenderer` and `lockArtwork`, with `rendererFrozen` and `artworkLocked`. `freezeRenderer` needs code at the renderer. `lockArtwork` needs an artwork. `firstPublishedAt` is set once and never cleared |
| Deploy input could wrap | The script cast environment values to uint64 and uint16 before validation. An advance of 69536 bps deployed as 4000 | Checked casts that revert. Tests run the real environment parsing. The script prints the resolved terms before sending and verifies the deployed state after |

Also fixed: a compiled Python file was tracked under `test/tbd/reference/__pycache__`. It is removed and ignored.

## Changed after the review, at the owner's request

Not a finding. A product decision, made after the review.

| Change | Why | How |
| --- | --- | --- |
| Mint to a recipient | `mint`, `remint` and `mintPublic` mint to the caller. A contract that buys on someone's behalf, a market action account for one, ends up holding the copy and can strand it. Shown in a scratch test against the owner's Market protocol (`ripe0x/market` at `d98aa17`): a mint sold as a Market action landed in the action's own account | `mintTo`, `remintTo`, `mintPublicTo`. Same checks and ledger entries. The copy, the wallet count and the event go to the recipient |
| Draft ERC-8060, `IERC721Value` | The owner's Shapes token already exposes `valueOf` and `burn` under this interface. TBD had `valueOf` with the same meaning and no `burn`. One interface lets any client treat both as a token with a redeemable floor | `burn(tokenId)`, holder only, pays exactly `valueOf`. Interface id `0x88495fe7` advertised. Refused before finalize, where the draft's zero value burn would strand the copy's price |
| The public price can be changed | It was set once at opening. An artist who misjudged it had no way to correct it except never selling the rest | `setPublicPrice`, artist only, only while the sale is open, never below `minPublicPrice`. The fee per copy follows the price. Exact payment protects a buyer whose mint lands after a change |
| The artist names the payout in `activate` | The creator chose the initial payout, and `activate()` took no arguments. An artist who activated without reading it consented to someone else's address | `Terms` has no `payout`. `activate(payout)` sets it, zero meaning the artist. It replaces any earlier `setPayout` |
| Last call replaced by `complete()` and a fixed grace | The owner's rules: the exit is for the wait, not a refund for someone who has seen the work and does not like it. The stream length is the creator's one number, as on Founding Patron. A version with no grace at all was built and judged too extreme: a short fixed window keeps an artist from closing every exit in one block | `complete()` is artist only, once, funded projects only, and touches no art. Exits end one `exitGrace` after it, or at the stream's own end if sooner. `exitGrace` is a term set by the factory, 3 days as launched, at most 30 days in the token with no floor, and changeable by the factory owner for later projects only. `lastCall`, `noticeLength`, `MIN_NOTICE`, `lastCalled` and `earliestEnd` are removed. Fixtures A and B keep every number. Fixture C gained a paid burn inside the grace |
| The fee now applies to the public sale too | A fee on early copies only was easy to avoid: an early limit of one copy and a large cap paid a fee on one copy. It also meant the fee recipient earned on the raise and not on the project | `openPublic` fixes `publicFeePerToken` at the project's rate. `mintPublic` books it in `feeOwed` and credits the rest to `publicProceeds`. Holder escrow is untouched |
| The fee rate is capped | The fee is set outside the artist's hands | `initialize` rejects `feeBps` above `MAX_FEE_BPS`, 10%. The factory enforces the same cap on its own setting |
| A factory, with a replaceable implementation | Nothing onchain announced a new project, so PND could neither discover one nor tell its own from a copy with another fee recipient. The owner also wanted a way to ship a fixed or improved implementation without touching live projects | `TBDFactory`. Projects became minimal proxy clones, terms moved from `immutable` to storage written once in `initialize`. The owner can repoint the factory. Live projects cannot be changed by anyone |

## Found and fixed while building

Recorded so a reviewer can see which classes of mistake already turned up.

| Found by | Problem | Fix |
| --- | --- | --- |
| Self review of `finalize` | An unbounded `streamLength` could overflow the stream end, so `finalize` would revert forever. A raise that cannot finalize can never refund | Window and stream bounded to 100 years, price to uint128 |
| Walking every accepted set of terms through `finalize` | In uncapped mode an unbounded `publicAllotment` could overflow the cap at finalize, with the same result | Allotment bounded to uint128 |
| Self review of `lastCall` | A very large `noticeLength` overflowed a uint64 addition and made `lastCall` revert | Fixed then. The function no longer exists, and `complete` does no arithmetic on terms |
| Mutation run | Two guards in `exitValue` and `openSpots` could never change a result, because `streamEnd` is zero until a successful finalize | Removed, with a comment and a test |
| Mutation run | The renderer's image only branch of `published` had no test | Test added |
| CI | The node lifecycle script assumed an unpinned block keeps the previous timestamp. Foundry 1.11 advances it | Every time sensitive block is pinned |
| Mutation run, earlier revision | A `lastCalled` check in the `earliestEnd` view could never change its result | Removed then. The view no longer exists |
| Deep invariant run, this revision | The test handler tried to mint between activation and a scheduled start, which the contract rightly refuses. A harness bug, not a contract bug. The CI seed did not reach it. The longer local run did | The handler waits for the window |

## Known limits and accepted risks

These are properties of the design, not bugs. Each is a decision recorded in issue #448.

* Delivery is trust. The contract cannot tell whether an artwork was published
* The factory owner chooses the implementation for future projects. A bad or hostile implementation would harm every project created after it, and none created before. `implementationOf` makes the choice visible. It does not make it safe
* Anyone can clone the implementation outside the factory, with any fee, any exit grace up to 30 days including none, and any terms the contract accepts. Such a project behaves the same and is not one the factory knows. Trust `isProject`, not the look of the contract
* A new implementation must take the same `initialize(Terms, address)` call. A change to the shape of the terms needs a new factory
* The stream length is nominal. The artist can call `complete` at any time after funding, including at once, and exits end three days later. A collector who is away for those three days is trusting the artist not to say "done" falsely
* `complete` needs no artwork. The contract cannot tell real work from none. What stands between a false "done" and the escrow is three days in which every holder can leave, and the artist's reputation
* Three days is the owner's product decision, not an oversight. It is short on purpose, and it is a factory setting: the owner can change it for projects created later, from zero to 30 days. A collector should read the project's own `exitGrace()`, not assume three days. At zero a holder has no time to leave after `complete`, and nothing in the code prevents the owner from choosing that for later projects An artist who calls `complete` and publishes after the three days gives nobody a refund for disliking the work. An artist who publishes first gives holders up to three days of it
* Remint stays open through the three days. Someone who remints then pays the full early price for a copy whose exit ends within three days. An interface should say so
* Activation proves the artist accepted the terms and the renderer that were in place, and chose the payout. It does not prove the terms are good, and the artist can change the payout and the renderer afterwards
* `activate(payout)` commits the artist's signature to the payout address and to nothing else. The terms are not in the call, so reviewing them first is on the artist and the interface. `activate(0)` pays the artist address and discards any payout set earlier with `setPayout`
* The wallet limit counts the receiving address. Anyone can use up an address's allowance by buying copies for it at full price. The copies are then that address's to exit or sell
* `burn` destroys a copy that is worth nothing, for nothing, by design of the draft interface. A person who wants their ETH should call `exit`, which refuses in that case. A burned public copy frees a spot the public sale can sell again
* The draft interface says a zero value copy burns for nothing. TBD refuses `burn` before finalize instead, while `valueOf` reads zero. A generic client must treat a revert as "not now"
* ERC-8060 is a draft. This pins the revision Shapes implements and promises nothing about later edits
* An artist can mint their own early copies to reach `minCopies`. It costs them the fee, and the copies are visible onchain
* `maxPerAddress` is per address
* The artist can change the public price at any time while the sale is open, in either direction, with no notice and no limit on how often. It is always at or above the floor, and the floor is at or above the early price. A buyer is protected by exact payment, not by a delay
* The public sale can open before the artwork is published. Opening it closes remint and leaves exits untouched
* The fee is earned on funding, not delivery. It is booked as money comes in, never streams, and is not returned when a holder exits
* The fee covers sales through this contract only. An artist can set the cap equal to the early limit and sell further copies from another contract
* With remints or exits, token ids can exceed `cap`. `cap` bounds live supply, not ids
* `exit` and `burn` are holder only. An approved operator cannot exit on a holder's behalf, so a token held by a contract can only exit if that contract can make the call. A copy in a market's escrow cannot be exited by its seller until it comes back
* There is no way for the artist to give up the role. Losing the artist key freezes art changes, the public sale and `complete`, so the stream then always runs its full length. It does not freeze money: `claim` is permissionless and exits keep working
* ETH forced into the contract outside its functions is not tracked and cannot be withdrawn
* `freezeRenderer` fixes which contract answers, not what it answers. A token frozen onto a renderer that still has setters is not permanent, and the token cannot check this. With the stock renderer, permanence needs `lockArtwork` too, and then holds only as far as the media URIs are themselves permanent
* The stock renderer can return to the project card if the artist clears both media fields before `lockArtwork`. `firstPublishedAt` still records the first publication
* The forced ETH transfer relies on a contract that self destructs in its creation transaction, which is how Solady implements it today

## Where a reviewer's time is best spent

1. The six step argument above. Try to break step 4 or find a seventh write to `held`
2. Rounding in `exitValue()` at the edges: the first and last second, a one wei locked part, a stream of a few seconds
3. `complete` and `streamEnd`: any path where the end moves later, moves twice, moves without the artist, lands sooner than three days after the call, or where an exit pays after it. Check the same block as `finalize`, a stream with exactly three days left and with one second more, the last second of the grace, and after the stream
4. The early versus public split by id: any path that mints an early copy at or above `firstPublicId`, or a public copy below it
5. `refundBatch`: effects and payouts interleave inside the loop under one reentrancy lock
6. `initialize` validation: any accepted set of terms under which `finalize` can revert, since a raise that cannot finalize can never refund
7. Activation: `windowEnd == 0` is the only "not activated" signal. Look for any write to `windowEnd` outside `activate`, and any state reachable before it
8. The deploy script's parsing: any environment value that ends up as a different term than was written
9. The clone design: initialization (once, atomically, never on the implementation), any write to a term outside `initialize`, and anything in the implementation a clone could be made to `delegatecall` into
10. The factory: the fee echo, salt namespacing, and that no owner setting reaches a project that exists
11. The public sale split: any public mint where `publicProceeds` plus the booked fee differs from the payment, or where the fee exceeds the rate, across price changes
12. `burn`: walk its five states (raise, failed, streaming early, public, ended early) against `valueOf`. Look for a state where the two disagree, and for any way to reach the zero value branch while a copy still has money behind it
13. The recipient forms: any difference between a caller form and its recipient form other than who receives, who is counted and who is named in the event
14. `activate(payout)`: any path where the payout in force when ETH is first accepted was not chosen by the artist

## Relation to FundingWorks

The mechanism follows FundingWorks v1 by TokenWorks as deployed in the Founding Patron campaign (`ripe0x/funding-works-ripe`, MIT). No code was copied. The holder side math is the same: the same refund formula, the same threshold and failed raise behaviour, the same remint split.

| Founding Patron | TBD |
| --- | --- |
| Transfers locked behind an operator allowlist with epochs | Transfers free from mint |
| Stream pushed to the creator inside every burn and remint, tracked by a checkpoint | Artist pulls a residual. No checkpoint and no settle ordering |
| Fee pushed at finalize and remint | Fee booked and pulled |
| Rounding dust swept after the stream | No dust. The residual absorbs it |
| No delivery event. The stream always runs its full length | `complete()`, the artist's own mark that the work is done, which ends the stream three days later. A public sale, and an art lifecycle that never moves money |
| The creator deploys one contract | Anyone can create a project through a factory. The artist must activate |
| Constructor and immutables | Minimal proxy clones, terms in storage written once |
| Allowlist mint, pause, surrender, redemption contracts, mutable name and description | Removed |
| Supply open ended, raise measured in wei | Edition cap, raise measured in copies |

## Before mainnet

Not done, and required before real funds:

1. A Sepolia rehearsal of the whole lifecycle with a factory owner, a creator, an artist, a payout address, a fee recipient and a collector that are all different wallets. The local node run already uses separate accounts for each, and swaps the implementation
2. An independent review of the release candidate commit

Settled by the owner on December 28, 2026: the factory owner is `0xcb43078c32423f5348cab5885911c3b5fae217f9` (ripe0x.eth), a single address with no timelock. The fee recipient is `0xea194A186EBe76A84E2B2027f5f23F81939c05AD`. The fee is 3%.

No live deployment has been made or requested.

## Decisions still open for the owner

None in the contract.

Settled, and recorded above: the factory owner and no timelock, the fee recipient and rate, a public price that can be changed, the payout named in `activate`, and exits that end one exit grace after the artist calls `complete`: three days as launched, a factory setting for later projects. Also settled, on December 29, 2026: the grace has a 30 day cap and no floor, so the owner can set zero, and the factory keeps its own copy of that cap and of the fee cap, so raising either takes a new factory as well as a new implementation.
