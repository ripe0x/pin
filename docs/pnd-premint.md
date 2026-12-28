# PND Premint

Fund a future artwork. Collectors buy early copies of a work that does not exist yet. If a minimum is met, the artist can claim an advance at once and the rest of the money streams to them. Until it has streamed, the holder of an early copy can burn it and take back whatever has not. The same token becomes the finished artwork.

Delivery is trust. Nothing in the contract can force the artist to make the work. What the contract does guarantee is the money: who can take what, and when.

Status: built and tested on branch `premint-v1`. Not deployed. Not audited. Before mainnet it needs a Sepolia rehearsal with separate factory owner, creator, artist, recipient and collector wallets, an independent review of the release candidate, and the owner's confirmation of the factory owner, the fee recipient, the fee rate and the royalty. Spec and decision history are in issue #448. The reviewer brief is [pnd-premint-audit-brief.md](pnd-premint-audit-brief.md).

## Where it lives

| Path | What |
| --- | --- |
| `contracts/src/premint/Premint.sol` | The token and all of the money. The implementation every project is cloned from |
| `contracts/src/premint/PremintRenderer.sol` | Stock renderer: project card before the artwork, the artwork after. Cloned per project |
| `contracts/src/premint/PremintFactory.sol` | Creates projects, announces them, and holds the fee and the implementation pointer for new ones |
| `contracts/src/premint/interfaces/` | `IPremint` (terms, events, errors) and `IPremintRenderer` |
| `contracts/script/DeployPremintFactory.s.sol` | One time: deploys the two implementations and the factory |
| `contracts/script/DeployPremint.s.sol` | Creates a project through the factory from environment values. Never activates it |
| `contracts/script/premint-abi.sh` | Writes the ABIs and prints their hashes |
| `contracts/test/premint/` | Unit, activation, factory, fixture, reentrancy, renderer, deploy and invariant tests |
| `contracts/test/premint/reference/` | Independent integer model (`premint_model.py`) and the script that prints the fixture values (`gen_fixtures.py`) |
| `contracts/script/test/e2e-premint-anvil.sh` | Full lifecycle against a local node through the factory and both deploy scripts, including an implementation swap |
| `contracts/script/test/mutate-premint.py` | Curated mutation run |

Premint does not depend on Surface. It is a standalone ERC721 with no proxy, no factory and no admin besides the artist.

## The deal, from each side

Artist: set an early price, a minimum, an edition size and a stream length. Nothing opens until you activate the project yourself. If the minimum is met you can claim the advance at once and the rest streams to you. Publish whenever. When you are done, call last call, and after the notice period what is left is yours. Nobody can make you show work or hit a date.

Collector: pay the early price for a numbered copy. If the raise falls short you get everything back. After that you can burn the token for whatever has not streamed, until the stream ends. The token is the artwork when it arrives.

## What a collector can rely on at mint

These hold for every project, whatever its terms. They are enforced when the project is created or in the code path, not left to the artist.

| Promise | How it is enforced |
| --- | --- |
| The artist agreed to this project | No ETH is accepted until the named artist calls `activate` |
| A failed raise refunds in full | `refund` pays the whole early price |
| Exits cannot be closed without warning | `noticeLength` is at least 7 days. `lastCall` can never end exits sooner than that after it is called |
| The public sale will not undercut the early price | `minPublicPrice` is at least `earlyPrice` |
| Terms never change | Every term is written once, when the project is created. There is no setter |
| The code never changes | A project is a minimal proxy that hard codes its implementation. Nobody can swap it, the factory owner included |
| The artist cannot take what holders can still exit for | `claimable` is computed after holders, always |

What a collector cannot rely on: that the stream runs its full nominal length. The artist can call `lastCall` in the same block the raise is funded. Exits then stay open for exactly `noticeLength` on the unchanged curve. So the honest way to read a project is two numbers, not one: the nominal `streamLength`, and the earliest possible end of exits, which is `noticeLength` after funding. `earliestEnd()` returns the earliest possible end as things stand right now.

Worked example with the fixture terms (price 0.05, advance 40%, fee 3%, 12 early copies, 0.6 ETH raised): the artist can claim 0.24 at once. With a 365 day stream and a 14 day notice, a last call made at once leaves every holder 14 days to exit for at least 96% of the locked part. With no floor on the notice, the same call would have moved 0.582 to the artist in one block with no chance to respond. That case is no longer possible.

## Terms

Every term is fixed when the project is created and can never change.

| Term | Meaning |
| --- | --- |
| `earlyPrice` | Wei per early copy. Exact payment only |
| `minCopies` | Early copies needed for the raise to succeed |
| `earlyLimit` | Max early copies. Zero means an uncapped window |
| `cap` | Max live copies. In uncapped mode it is fixed at finalize as early copies sold plus `publicAllotment` |
| `windowStart`, `windowLength` | The scheduled start, and how long the early mint runs. The window opens at the scheduled start or at activation, whichever is later, and always runs its full length from there |
| `streamLength` | Seconds over which the locked part streams |
| `advanceBps` | Share of the price the artist can claim at once |
| `feeBps`, `feeRecipient` | Share of every primary sale booked as a fee: each early copy at a successful finalize, each remint, each public copy as it sells. At most 10% (`MAX_FEE_BPS`). Zero allowed |
| `noticeLength` | Seconds between `lastCall` and the end of exits. At least 7 days (`MIN_NOTICE`) |
| `minPublicPrice` | Floor for the public sale price. At least `earlyPrice`. Equal keeps the artist free to price the public sale the same. Higher promises early collectors a discount |
| `maxPerAddress` | Lifetime primary mints per address across every mint path. Zero means no limit |
| `royaltyBps` | EIP2981 rate. The receiver follows the payout address |

Bounds: the window and the stream are each at most 100 years, the scheduled start at most 100 years out, the price and the public allotment at most uint128, the fee at most 10%, the royalty at most 50%. They exist so that `finalize` can never revert on an accepted set of terms, since a raise that cannot finalize can never refund.

Per early copy: `advance = price * advanceBps / 10000`, `fee = price * feeBps / 10000`, `locked = price - advance - fee`. The locked part is what streams, and the most an exit can ever pay.

## Lifecycle

| State | Enters when | What can happen |
| --- | --- | --- |
| Inactive | Creation | The artist can set the renderer and the payout address, and `activate`. Nobody can mint or finalize |
| Pending | `activate`, if the scheduled start is still ahead | Nothing |
| Open | The later of the scheduled start and `activate` | `mint` |
| Closed | The window passes, or a capped early limit sells out | `finalize` |
| Failed | `finalize` with fewer than `minCopies` | `refund` for the full price |
| Streaming | `finalize` with enough copies | `exit`, `remint`, `claim`, `lastCall`, `openPublic`, `mintPublic` |
| Ended | The stream runs out, or the notice after `lastCall` runs out | `claim`, `openPublic`, `mintPublic` |

Anyone can call `finalize`. The stream clock starts at finalize.

## Activation

Anyone can create a project and name any address as its artist, with any payout address. So a project existing proves nothing about the artist. `activate()` is the artist's consent: it can only be called by the artist, once, and until it is called `mint` and `finalize` revert and the contract holds no ETH.

The artist should read the terms, the payout address and the renderer before activating. All three are readable onchain, the payout and the renderer can only be changed by the artist, and the `Activated` event records the payout and renderer in force at that moment.

A scheduled start in the future is kept. If activation comes after the scheduled start, the window opens at activation and still runs its full length. There is no way to end up with a shortened window, and no need to create a new project to reschedule.

Transfers are free in every state. Value follows the token, and the only way to take ETH out of a token is to burn it. So there is no way to drain a token and then sell it.

## Money

One storage counter, `held`, is the ETH inside the early escrow.

Every live early copy has the same exit value at the same moment:

`exitValue = locked - locked * (now - streamStart) / streamLength`

It never rises, and it is zero at and after `streamEnd`. So what holders are owed is always `liveEarly * exitValue`. The artist can claim only what is left above that:

`claimable = held - liveEarly * exitValue + publicProceeds`

Holders are computed first. No ordering of calls can leave them short, and no rounding dust needs sweeping. The advance is not pushed at finalize. It is simply claimable from that moment.

| Action | Effect on the ledger |
| --- | --- |
| `mint` | `held += price * quantity` |
| `finalize`, success | The fee moves from `held` to `feeOwed`. No external call |
| `exit` | The copy is burned, `held -= exitValue`, the holder is paid |
| `remint` | `feeOwed += fee`, `held += price - fee` |
| `claim` | The artist's residual and the public proceeds go to the payout address |
| `claimFee` | The booked fee goes to the fee recipient |
| `mintPublic` | `feeOwed += fee`, `publicProceeds += payment - fee`. Never enters `held` |

Remint needs no special case. The new copy has the same exit value as every other early copy, and the rest of what the reminter paid falls into the artist's claimable amount: the advance plus the share that would already have streamed. This is the same math as Founding Patron.

The fee is pulled, never pushed, so a broken fee recipient cannot block finalize, remint or a public mint. Payouts to holders use a transfer that a reverting receiver cannot block.

## The fee

One rate, `feeBps`, on every primary sale. A project's recipient and rate are fixed when it is created and can never change. The contract caps the rate at 10%. Projects created through the factory carry the factory's current fee.

| Moment | Fee |
| --- | --- |
| The raise succeeds (`finalize`) | `feeBps` of the early price, for every early copy sold |
| Each remint | The same, on that copy |
| Each public copy | `feeBps` of the public price. The amount per copy is fixed when the sale opens (`publicFeePerToken`) |
| The raise fails | None. Collectors get the full price back |
| A holder exits | None. The fee already booked on that copy is not returned |
| Resales and royalties | None. Royalties go to the artist's payout address |

Each fee rounds down per copy. Anyone can call `claimFee()` to send what is booked to the recipient.

With the fixture terms and a 3% fee: 13 early payments of 0.05 book 0.0195, and 20 public copies at 0.12 book 0.072. Total 0.0915 on 3.05 taken in, which is 3%.

Three things to know:

* The fee is earned on funding, not on delivery. It is booked when money comes in and never streams
* A collector who exits gets the unstreamed locked part back. The advance and the fee on that copy stay where they went
* The fee is a term of the project, not a referral. It applies wherever the mint happens. The factory sets it for every project it creates, and the artist accepts it by activating. An artist who clones the implementation themselves, outside the factory, can set any fee including zero. Such a project is not one the factory knows

## Ending the stream

The stream ends one of two ways. It runs out at `streamStart + streamLength`. Or the artist calls `lastCall`, once, which moves the end to now plus `noticeLength` if that is earlier. Exits stay open on the same curve until the end. After it, everything left in escrow is the artist's.

`lastCall` can shorten the stream and never extend it. The notice is at least 7 days, so the soonest exits can ever close is 7 days after the call. If less than the notice is left when it is called, the stream just runs out on its original date. If the whole stream is shorter than the notice, `lastCall` changes nothing.

`lastCall` is not tied to the artwork. The artist can call it before or after publishing. There is no delivery deadline and no required update.

No art action moves money. Setting or revising the artwork, opening the public sale and the two locks are separate calls, and none of them touches the escrow.

## Public sale

The artist opens the public sale once, with `openPublic(price)`, and sets the real price at that moment. It must be at or above `minPublicPrice`, which is itself at or above the early price. The price cannot be changed afterwards.

Opening the public sale:

* can happen before the artwork is published. The two are independent
* closes remint for good
* leaves exits exactly as they were. Early copies keep their exit value until the stream ends
* moves no escrow. Public proceeds are kept apart and never count toward what holders are owed
* fixes the fee per public copy, at the project's fee rate

## Supply and ids

* Live supply is live early copies plus public copies. It never exceeds `cap`
* Open remint spots are early copies sold in the window minus live early copies, while remint is open. Unsold early capacity never becomes a remint spot
* Remint closes when the public sale opens, when `lastCall` is called, or when the stream ends
* Public capacity is `cap` minus live supply. An exit after the public sale opens frees a public slot
* Ids start at 1 and only go up. A burned id is never used again, so with remints or exits the highest id can exceed `cap`
* Every id below the first public id is an early copy. `isEarly(id)` reads this onchain

## Artwork

The token holds a renderer address. `tokenURI` and `contractURI` delegate to the renderer. With no renderer set, the token returns a minimal onchain name.

A renderer serves one token, stores that token's address itself, and takes only the id. The stock renderer shows a project card until the artist sets an artwork, then that artwork on every live copy. Name, id and early status are assembled onchain, so copies are numbered without per token files.

## Permanence

Two separate locks, on two contracts. Neither alone makes the artwork permanent.

| Lock | Where | What it fixes | What it leaves open |
| --- | --- | --- | --- |
| `freezeRenderer()` | Token | Which contract answers `tokenURI`. Read it with `rendererFrozen()` | Anything that renderer can still change about its own output |
| `lockArtwork()` | Stock renderer | What the stock renderer returns. Read it with `artworkLocked()` | The token can still be pointed at a different renderer |

Only both together fix the output, and then only as far as the media is itself permanent: an `ipfs://` or onchain URI holds, an `https://` URL can change under a locked renderer. A custom renderer carries its own assumptions, and `freezeRenderer` says nothing about them.

`freezeRenderer` requires a renderer with code at its address, so the pointer cannot be frozen onto nothing. `lockArtwork` requires an artwork to be set.

Revisions stay possible until `lockArtwork`. The artist can replace the artwork, and can clear both media fields, which puts the display back to the project card. `published()` is that current display state. `firstPublishedAt` is the history: it is set the first time an artwork is set and never cleared.

Notes keep working after both locks.

## Notes

`note(text, mediaURI)` emits the text in an event and updates `noteCount` and `lastNoteAt` in storage. The event keeps the words without any server. The two stored values let a renderer or another contract see when the artist last posted. Posting is never required and has no effect on money.

## What the contract does not do

* It cannot force delivery. A collector's protection is the exit, and it shrinks with time
* It does not guarantee the full stream length. The artist can end the stream early with `lastCall`. The guarantee is the notice, at least 7 days
* It does not stop a creator from choosing odd terms. Activation means the artist accepted them, not that they are good
* It does not stop an artist from selling more copies somewhere else, outside this contract and its fee
* The wallet limit is per address and does not stop someone using many addresses
* An artist can buy their own early copies to reach the minimum. It costs them the fee
* There is no pause and no rescue function. ETH forced into the contract outside its functions stays there

## The factory

`PremintFactory` is one shared contract. It does three jobs.

1. **Creates projects.** `create(terms)` clones the token and its stock renderer, sets every term, wires the two together, and emits `ProjectCreated(project, artist, creator, renderer, implementation)`. Anyone can call it for any artist. The caller gets no role. The project stays inactive until the artist calls `activate()`
2. **Says which projects are PND's.** `isProject(address)` and `implementationOf(address)` answer for any address. The event is how the indexer finds new projects
3. **Holds what the owner can change for new projects.** The implementation new projects are cloned from, the fee, and a pause

| Owner setting | Call | Reaches existing projects |
| --- | --- | --- |
| Token implementation | `setImplementation(address)` | No |
| Stock renderer implementation | `setRendererImplementation(address)` | No |
| Fee recipient and rate, at most 10% | `setFee(address, uint16)` | No |
| Pause creation | `setPaused(bool)` | No |

Why none of it reaches an existing project: a project is an EIP-1167 minimal proxy, 45 bytes that hard code the address of the implementation it was created from. There is no admin slot and no upgrade function. The factory holds no role in any project, and neither does its owner. `implementationOf(project)` is recorded at creation and never changes, so anyone can check which code a project runs.

So "upgrade" means this: the owner deploys a new implementation and points the factory at it. Projects created afterwards run the new code. Projects created before keep running the code their collectors minted against.

The fee is passed in the terms and must equal the factory's current fee, or `create` reverts with `FeeMismatch`. That makes the caller acknowledge the fee, and means a fee change that lands first can never push a project through at a rate its creator did not see.

Trust: the owner chooses the code that future projects run. An artist activating a project, and a collector minting from one, rely on that implementation being the reviewed one. Check `implementationOf`. The owner should be a multisig.

## Deploy

No deployment has been made. Rehearse on Sepolia first, with a factory owner, a creator, an artist, a payout address, a fee recipient and at least one collector that are all different wallets.

### Once: the factory

```bash
cd contracts
PREMINT_FACTORY_OWNER="$FACTORY_OWNER" PREMINT_FEE_RECIPIENT="$FEE_RECIPIENT" PREMINT_FEE_BPS="$FEE_BPS" \
forge script script/DeployPremintFactory.s.sol --rpc-url https://sepolia.gateway.tenderly.co --account "$DEPLOYER_KEYSTORE" --broadcast
```

All three values are owner decisions and none has a default. A fee of zero must be written out as `0`. The script deploys the token implementation, the renderer implementation and the factory, prints the three addresses, and reads the factory back to check every setting.

### Per project

```bash
cd contracts
PREMINT_FACTORY="$FACTORY" \
PREMINT_NAME="Future Work" PREMINT_SYMBOL=FUTURE \
PREMINT_ARTIST="$ARTIST" PREMINT_PAYOUT="$PAYOUT" \
PREMINT_EARLY_PRICE=50000000000000000 PREMINT_MIN_PUBLIC_PRICE=100000000000000000 \
PREMINT_MIN_COPIES=10 PREMINT_EARLY_LIMIT=20 PREMINT_CAP=30 \
PREMINT_WINDOW_LENGTH=604800 PREMINT_STREAM_LENGTH=31536000 PREMINT_NOTICE_LENGTH=1209600 \
PREMINT_ADVANCE_BPS=4000 PREMINT_ROYALTY_BPS="$ROYALTY_BPS" \
forge script script/DeployPremint.s.sol --rpc-url https://sepolia.gateway.tenderly.co --account "$DEPLOYER_KEYSTORE" --broadcast
```

What the script does:

1. Reads every term from the environment, and the fee from the factory. A value that does not fit its type stops the script. It is never cut down to a different valid term. `PREMINT_NOTICE_LENGTH` is required. A fee in the environment is ignored
2. Prints the resolved terms, the fee and the recipients before sending anything
3. Calls `create` on the factory: one transaction for the token and its renderer, already wired
4. Reads the project back and compares every term and recipient with what was asked for, and checks the factory knows it
5. Stops there. It never activates

Then the artist, from the artist wallet:

1. Reads the printed terms against `cast call` on the token
2. Changes the payout address or the renderer if they want
3. Calls `activate()`

Optional values and their defaults are listed at the top of the script. Creating a project costs about 640k gas.

### A new implementation later

Deploy the new implementation, then have the factory owner call `setImplementation(newImplementation)`. Nothing else moves. The new implementation must accept the same `initialize(Terms, address)` call. If the terms themselves need to change shape, that is a new factory.

## Verify the source

Compiler settings are pinned in `contracts/foundry.toml`: solc 0.8.24, optimizer on, 200 runs, no `via_ir`. Verify the three shared contracts once. With `ETHERSCAN_API_KEY` set:

```bash
cd contracts
forge verify-contract "$IMPLEMENTATION" src/premint/Premint.sol:Premint --chain sepolia --watch
forge verify-contract "$RENDERER_IMPLEMENTATION" src/premint/PremintRenderer.sol:PremintRenderer --chain sepolia --watch
forge verify-contract "$FACTORY" src/premint/PremintFactory.sol:PremintFactory \
  --chain sepolia --rpc-url https://sepolia.gateway.tenderly.co --guess-constructor-args --watch
```

The two implementations take no constructor arguments. Projects need no verification of their own: each is a standard minimal proxy, which explorers recognize and link to the verified implementation.

## Export the ABI

```bash
cd contracts
bash script/premint-abi.sh
```

Writes `Premint.abi.json`, `PremintRenderer.abi.json` and `PremintFactory.abi.json` to `out/premint-abi` with sorted keys and prints their sha256. The hashes depend only on the sources and the pinned compiler settings, so the same commit gives the same hashes on any machine. The frontend and `packages/abi` are not wired to these yet.

## Test

```bash
cd contracts
forge test --match-path 'test/premint/**'
FOUNDRY_PROFILE=invariant FOUNDRY_INVARIANT_FAIL_ON_REVERT=true forge test --match-path 'test/premint/invariants/*'
bash script/test/e2e-premint-anvil.sh
python3 -I script/test/mutate-premint.py .
python3 -I test/premint/reference/gen_fixtures.py
```

Results for the current commit are in the [reviewer brief](pnd-premint-audit-brief.md).
