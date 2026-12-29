# TBD

TBD is the product's name, not a placeholder. It was called Premint while it was being built, and the branch and some history still use that word.

Fund a future artwork. Collectors buy early copies of a work that does not exist yet. If a minimum is met, the artist can claim an advance at once and the rest of the money streams to them. Until it has streamed, the holder of an early copy can burn it and take back whatever has not. The same token becomes the finished artwork.

Delivery is trust. Nothing in the contract can force the artist to make the work. What the contract does guarantee is the money: who can take what, and when.

Status: built and tested on branch `premint-v1`. Not deployed. Not audited. Before mainnet it needs a Sepolia rehearsal with separate factory owner, creator, artist, recipient and collector wallets, and an independent review of the release candidate. The factory owner, the fee recipient and the fee rate are settled (see [Deploy](#deploy)). The royalty is a per project term. Spec and decision history are in issue #448. The reviewer brief is [pnd-tbd-audit-brief.md](pnd-tbd-audit-brief.md).

## Where it lives

| Path | What |
| --- | --- |
| `contracts/src/tbd/TBD.sol` | The token and all of the money. The implementation every project is cloned from |
| `contracts/src/tbd/TBDRenderer.sol` | Stock renderer: project card before the artwork, the artwork after. Cloned per project |
| `contracts/src/tbd/TBDFactory.sol` | Creates projects, announces them, and holds the fee, the exit grace and the implementation pointer for new ones |
| `contracts/src/tbd/interfaces/` | `ITBD` (terms, events, errors), `ITBDRenderer`, and `IERC721Value` (draft ERC-8060) |
| `contracts/script/DeployTBDFactory.s.sol` | One time: deploys the two implementations and the factory |
| `contracts/script/DeployTBD.s.sol` | Creates a project through the factory from environment values. Never activates it |
| `contracts/script/tbd-abi.sh` | Writes the ABIs and prints their hashes |
| `contracts/test/tbd/` | Unit, activation, factory, fixture, reentrancy, renderer, recipient, value, public price, deploy and invariant tests |
| `contracts/test/tbd/reference/` | Independent integer model (`tbd_model.py`) and the script that prints the fixture values (`gen_fixtures.py`) |
| `contracts/script/test/e2e-tbd-anvil.sh` | Full lifecycle against a local node through the factory and both deploy scripts, including an implementation swap |
| `contracts/script/test/mutate-tbd.py` | Curated mutation run |

TBD does not depend on Surface. Each project is a standalone ERC721 with no admin besides the artist and no way to change its code.

## The deal, from each side

Artist: set an early price, a minimum, an edition size and a stream length. Nothing opens until you activate the project yourself. If the minimum is met you can claim the advance at once and the rest streams to you. Publish whenever. When the work is done, call `complete`: exits stay open three more days, then end, and what is left is yours. Nobody can make you show work or hit a date, and nothing checks that call but your own name.

Collector: pay the early price for a numbered copy. If the raise falls short you get everything back. After that you can burn the token for whatever has not streamed, until the stream ends or three days after the artist marks the work as done, whichever comes first. The exit is for the wait, not for judging the result. It covers you if the artist goes quiet, and it gives you three days to leave once the artist says they are done. It does not check that they are. The token is the artwork when it arrives.

## What a collector can rely on at mint

These hold for every project, whatever its terms. They are enforced when the project is created or in the code path, not left to the artist.

| Promise | How it is enforced |
| --- | --- |
| The artist agreed to this project | No ETH is accepted until the named artist calls `activate` |
| The artist chose where the money goes | Whoever creates a project cannot set the payout address. The artist names it in `activate(payout)` |
| A failed raise refunds in full | `refund` pays the whole early price |
| Exits end only at the stream's end or three days after the artist's word | `streamEnd` is written by `finalize` and by `complete`, which only the artist can call, once, and which can only shorten it, to the project's `exitGrace` after the call. The factory sets that term, 3 days as launched, and it is fixed once the project exists |
| The public sale will not undercut the early price | `minPublicPrice` is at least `earlyPrice`, and the public price can never be set below it, at opening or later |
| Nobody pays a price they did not send | Every mint takes the exact price or reverts, so a price change that lands first refuses the mint instead of overcharging |
| Terms never change | Every term is written once, when the project is created. There is no setter |
| The code never changes | A project is a minimal proxy that hard codes its implementation. Nobody can swap it, the factory owner included |
| The artist cannot take what holders can still exit for | `claimable` is computed after holders, always |

What a collector cannot rely on: that the stream runs its full nominal length. The artist can call `complete` at any moment after the raise is funded, including the same block, and the contract cannot tell real work from none. What a collector can rely on: after that call, exits stay open for three days on the same curve, and until they end the artist can take nothing a holder could still leave with. So an artist who calls it with nothing made gains only what holders who did not act within three days left behind. A collector who is away for those three days is trusting the artist. If the artist never calls `complete`, the exit stays open on its curve until the stream runs out.

Worked example with the fixture terms (price 0.05, advance 40%, fee 3%, 12 early copies, 0.6 ETH raised): the artist can claim 0.24 at once, and the other 0.342 streams over 365 days while holders can still take their share back. If the artist calls `complete` in the block the raise is funded, they still have only the 0.24 for three days, and every holder can leave in that time with almost all of their 0.0285. After the three days the artist can claim what holders left: 0.582 in all if nobody exited, everything but the 0.018 fee.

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
| `exitGrace` | Seconds exits stay open after the artist calls `complete`. Set by the factory, not by whoever creates the project. 3 days as launched. At most 30 days (`MAX_EXIT_GRACE`). Zero is allowed and means `complete` ends exits in its own block |
| `advanceBps` | Share of the price the artist can claim at once |
| `feeBps`, `feeRecipient` | Share of every primary sale booked as a fee: each early copy at a successful finalize, each remint, each public copy as it sells. At most 10% (`MAX_FEE_BPS`). Zero allowed |
| `minPublicPrice` | Floor for the public sale price. At least `earlyPrice`. Equal keeps the artist free to price the public sale the same. Higher promises early collectors a discount |
| `maxPerAddress` | Lifetime primary mints per receiving address across every mint path. Zero means no limit |
| `royaltyBps` | EIP2981 rate. The receiver follows the payout address |

Bounds: the window and the stream are each at most 100 years, the scheduled start at most 100 years out, the price and the public allotment at most uint128, the fee at most 10%, the royalty at most 50%. They exist so that `finalize` can never revert on an accepted set of terms, since a raise that cannot finalize can never refund.

Per early copy: `advance = price * advanceBps / 10000`, `fee = price * feeBps / 10000`, `locked = price - advance - fee`. The locked part is what streams, and the most an exit can ever pay.

## Lifecycle

| State | Enters when | What can happen |
| --- | --- | --- |
| Inactive | Creation | The artist can set the renderer, and `activate(payout)`. Nobody can mint or finalize |
| Pending | `activate`, if the scheduled start is still ahead | Nothing |
| Open | The later of the scheduled start and `activate` | `mint`, `mintTo` |
| Closed | The window passes, or a capped early limit sells out | `finalize` |
| Failed | `finalize` with fewer than `minCopies` | `refund` or `burn` for the full price |
| Streaming | `finalize` with enough copies | `exit`, `burn`, `remint`, `claim`, `complete`, `openPublic`, `setPublicPrice`, `mintPublic` |
| Ended | The stream runs out, or three days pass after the artist calls `complete` | `claim`, `burn` for nothing, `openPublic`, `setPublicPrice`, `mintPublic` |

`remint` and `mintPublic` each have a recipient form too, `remintTo` and `mintPublicTo`. See [Buying for someone else](#buying-for-someone-else).

Anyone can call `finalize`. The stream clock starts at finalize.

## Activation

Anyone can create a project and name any address as its artist. So a project existing proves nothing about the artist. `activate(payout)` is the artist's consent: it can only be called by the artist, once, and until it is called `mint` and `finalize` revert and the contract holds no ETH.

It is also where the artist says where the money goes. The terms have no payout field, so whoever creates a project cannot choose it. `activate(payout)` sets the address that receives claims and royalties. Zero means the artist's own address. It replaces anything set before it, including an earlier `setPayout`. Until activation the payout reads as the artist. The artist can still change it later with `setPayout`.

The artist should read the terms and the renderer before activating. Both are readable onchain, the renderer can only be changed by the artist, and the `Activated` event records the payout and renderer in force at that moment.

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
| `mint`, `mintTo` | `held += price * quantity` |
| `finalize`, success | The fee moves from `held` to `feeOwed`. No external call |
| `exit` | The copy is burned, `held -= exitValue`, the holder is paid |
| `burn` | Pays exactly `valueOf`: an exit while streaming, a refund after a failed raise. A copy worth nothing is destroyed and no ledger value moves |
| `remint`, `remintTo` | `feeOwed += fee`, `held += price - fee` |
| `claim` | The artist's residual and the public proceeds go to the payout address |
| `claimFee` | The booked fee goes to the fee recipient |
| `mintPublic`, `mintPublicTo` | `feeOwed += fee`, `publicProceeds += payment - fee`. Never enters `held` |
| `setPublicPrice` | None. It changes the price and the fee per copy for later public mints only |

Remint needs no special case. The new copy has the same exit value as every other early copy, and the rest of what the reminter paid falls into the artist's claimable amount: the advance plus the share that would already have streamed. This is the same math as Founding Patron.

The fee is pulled, never pushed, so a broken fee recipient cannot block finalize, remint or a public mint. Payouts to holders use a transfer that a reverting receiver cannot block.

## The fee

One rate, `feeBps`, on every primary sale. A project's recipient and rate are fixed when it is created and can never change. The contract caps the rate at 10%. Projects created through the factory carry the factory's current fee.

| Moment | Fee |
| --- | --- |
| The raise succeeds (`finalize`) | `feeBps` of the early price, for every early copy sold |
| Each remint | The same, on that copy |
| Each public copy | `feeBps` of the public price in force when it sells. The amount per copy (`publicFeePerToken`) follows the price |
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

The stream ends one of two ways. It runs out at `streamStart + streamLength`. Or the artist calls `complete`, which ends it one `exitGrace` later, or on its own date if that is sooner. The grace is three days as launched, and this document says three days throughout. A project created after the factory owner changes the setting carries its own value: read `exitGrace()`. After the end, everything left in escrow is the artist's.

`complete()` is the artist saying the work is done. It is its own call. It reads nothing from the renderer and changes nothing about the art, so publishing an image, swapping a renderer or locking the artwork never ends exits by accident, and ending exits never touches the art.

* Artist only, once, never undone. `completedAt` records the moment
* If the stream has more than three days left, it now ends three days after the call. Until then exits and remint stay open on the same curve, and the call itself moves no money. It can only shorten the stream, never extend it
* With three days or less of stream left, or after the stream has run out, it is only a marker and moves nothing
* It needs no artwork. It can be called from the block the raise is funded. It is the artist's word
* The three days are the project's `exitGrace`, a term written once at creation like every other. The factory owner sets the value new projects get, from zero to 30 days. Changing it never reaches a project that exists, and the artist and the creator have no say in it. A project created at zero gives holders no time after `complete`: read `exitGrace()` before buying

Why three days, and not none or more: the exit protects a collector while they wait for work that does not exist yet. It is not a review period for work that does. With no grace at all, an artist could close every exit in the block the raise is funded and holders would have no move. Three days makes that impossible and stays short. An artist who wants no one leaving after seeing the piece calls `complete`, waits the three days, then publishes. An artist who publishes first gives holders up to three days to leave after seeing it.

There is no delivery deadline and no required update.

## Public sale

The artist opens the public sale once, with `openPublic(price)`, and sets the real price at that moment. It must be at or above `minPublicPrice`, which is itself at or above the early price.

While the sale is open the artist can move the price with `setPublicPrice(price)`, up or down, as often as they like, never below `minPublicPrice`. The floor is a term and never moves. Each copy is booked at the price it sold at, and a change never reprices a copy already sold. A mint must send the exact current price, so a buyer whose transaction lands after a change is refused, not charged the new price. `setPublicPrice` cannot open the sale and does nothing else: it moves no escrow, does not reopen remint, and does not change which ids are early.

Opening the public sale:

* can happen before the artwork is published. The two are independent
* closes remint for good
* leaves exits exactly as they were. Early copies keep their exit value until the stream ends
* moves no escrow. Public proceeds are kept apart and never count toward what holders are owed
* sets the fee per public copy, at the project's fee rate on the price

## Supply and ids

* Live supply is live early copies plus public copies. It never exceeds `cap`
* Open remint spots are early copies sold in the window minus live early copies, while remint is open. Unsold early capacity never becomes a remint spot
* Remint closes when the public sale opens or when the stream ends, which `complete` can bring forward to three days after the call
* Public capacity is `cap` minus live supply. An exit or a burn after the public sale opens frees a public slot, whichever kind of copy it was
* Ids start at 1 and only go up. A burned id is never used again, so with remints or exits the highest id can exceed `cap`
* Every id below the first public id is an early copy. `isEarly(id)` reads this onchain

## Buying for someone else

Every mint path has a recipient form: `mintTo(quantity, recipient)`, `remintTo(recipient)` and `mintPublicTo(quantity, recipient)`. The caller pays, the recipient gets the copies, and each returns the first id minted. Everything else is identical to `mint`, `remint` and `mintPublic`: the same checks, the same price, the same ledger entries.

They exist because the plain forms mint to the caller. A contract that buys through `mint`, such as a checkout, a relayer or another protocol's account, ends up holding the copy itself, and if it has no way to move tokens the copy is stranded. Through the recipient form the copy goes straight to the person.

* The wallet limit counts against the recipient, not the payer. So someone can spend another address's allowance, but only by paying full price for a copy that address then owns
* The recipient owns the exit and any refund. Paying for a copy gives no claim on it
* The mint uses `_mint`, not `_safeMint`. A recipient contract gets no callback and must be able to hold an ERC721
* The zero address is refused

## The value interface

TBD implements `IERC721Value`, draft ERC-8060, the same interface Shapes uses: an ERC721 that carries redeemable ETH. Interface id `0x88495fe7`, advertised through ERC165. The standard is still a draft, so this pins the revision Shapes implements.

* `valueOf(tokenId)`: what burning the copy would pay right now. The exit value for an early copy while streaming, the full early price after a failed raise, zero otherwise. Reverts for an id that does not exist
* `burn(tokenId)`: holder only. Destroys the copy and pays exactly `valueOf`

| State | `valueOf` | `burn` |
| --- | --- | --- |
| During the raise, before `finalize` | 0 | Reverts with `NotFinalized` |
| Failed raise | The full early price | The same as `refund` |
| Streaming, early copy | `exitValue()` | The same as `exit` |
| Streaming or ended, public copy | 0 | Destroys it. No ETH moves |
| Ended, early copy | 0 | Destroys it. No ETH moves |

Two things differ from `exit`, on purpose. `exit` refuses to burn a copy for nothing, so it is the safe call for a person. `burn` follows the draft and will destroy a copy that is worth nothing, because a generic client needs one call that means the same thing on every such token. And `burn` is refused during the raise, where the draft would have it destroy a zero value copy: a copy burned then would leave its whole price behind with nobody entitled to it.

A burn that pays emits `Exited` or `Refunded`, the same as the call it stands for. A burn for nothing emits `Burned`. A burned copy frees its spot: an early one returns to the remint pool while remint is open, and either kind adds to public capacity.

An approved operator cannot burn. It has to take the copy by transfer first.

## Working with a marketplace

A project is a plain ERC721 with ERC165 and ERC2981, so it lists anywhere. Three things are worth knowing on a market that takes custody of the token or enforces royalties.

* The exit travels with the token. While a copy sits in a market's escrow the seller cannot exit it, and whoever buys it can. A listed copy keeps losing exit value while it waits
* `valueOf` is a hard floor for an early copy while streaming. A client can show it beside a price and warn about an ask below it
* Where the royalty is enforced, it is paid to the payout address. If that market credits royalties to a balance that only the credited address can withdraw, the payout address must be a wallet or a contract that can make that call

Every project created from one implementation has the same code hash, the 45 byte proxy. A market that pins a collection's code hash is pinning something that can never change for that project.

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
* It does not guarantee the stream length. The artist can call `complete` at any time after funding, and exits then end three days later
* It does not check that anything was made before `complete` is called
* It does not stop a creator from choosing odd terms. Activation means the artist accepted them, not that they are good
* It does not stop an artist from selling more copies somewhere else, outside this contract and its fee
* The wallet limit is per receiving address and does not stop someone using many addresses. Anyone can use up an address's allowance by buying copies for it at full price
* `burn` will destroy a copy that is worth nothing, for nothing. `exit` will not
* An artist can buy their own early copies to reach the minimum. It costs them the fee
* There is no pause and no rescue function. ETH forced into the contract outside its functions stays there

## The factory

`TBDFactory` is one shared contract. It does three jobs.

1. **Creates projects.** `create(terms)` clones the token and its stock renderer, sets every term, wires the two together, and emits `ProjectCreated(project, artist, creator, renderer, implementation)`. Anyone can call it for any artist. The caller gets no role and cannot set the payout. The project stays inactive until the artist calls `activate(payout)`
2. **Says which projects are PND's.** `isProject(address)` and `implementationOf(address)` answer for any address. The event is how the indexer finds new projects
3. **Holds what the owner can change for new projects.** The implementation new projects are cloned from, the fee, the exit grace, and a pause

| Owner setting | Call | Reaches existing projects |
| --- | --- | --- |
| Token implementation | `setImplementation(address)` | No |
| Stock renderer implementation | `setRendererImplementation(address)` | No |
| Fee recipient and rate, at most 10% | `setFee(address, uint16)` | No |
| Exit grace after `complete`, 0 to 30 days | `setExitGrace(uint64)` | No |
| Pause creation | `setPaused(bool)` | No |

Why none of it reaches an existing project: a project is an EIP-1167 minimal proxy, 45 bytes that hard code the address of the implementation it was created from. There is no admin slot and no upgrade function. The factory holds no role in any project, and neither does its owner. `implementationOf(project)` is recorded at creation and never changes, so anyone can check which code a project runs.

So "upgrade" means this: the owner deploys a new implementation and points the factory at it. Projects created afterwards run the new code. Projects created before keep running the code their collectors minted against.

The fee is passed in the terms and must equal the factory's current fee, or `create` reverts with `FeeMismatch`. That makes the caller acknowledge the fee, and means a fee change that lands first can never push a project through at a rate its creator did not see. The exit grace works the same way: `exitGrace` in the terms must equal the factory's, or `create` reverts with `ExitGraceMismatch`.

Trust: the owner chooses the code that future projects run. An artist activating a project, and a collector minting from one, rely on that implementation being the reviewed one. Check `implementationOf`. There is no timelock on the owner's settings: a change applies to the next project created, and to no project that already exists.

## Deploy

No deployment has been made. Rehearse on Sepolia first, with a factory owner, a creator, an artist, a payout address, a fee recipient and at least one collector that are all different wallets.

Settled for mainnet (December 28, 2026):

| Setting | Value |
| --- | --- |
| Factory owner | `0xcb43078c32423f5348cab5885911c3b5fae217f9` (ripe0x.eth) |
| Fee recipient | `0xea194A186EBe76A84E2B2027f5f23F81939c05AD` |
| Fee | 3% (`300` bps) on every primary sale |
| Exit grace | 3 days (`259200` seconds) after the artist calls `complete` |
| Exit grace cap | 30 days, in the token and mirrored in the factory. No floor: the owner can set zero. Raising the cap takes a new implementation and a new factory |
| Timelock | None. The owner is a single address and its settings apply to the next project created |
| Royalty | Not a factory setting. Each project sets its own `royaltyBps` |

### The deploy script

`contracts/script/deploy-tbd.sh <anvil|sepolia|mainnet>` deploys the token implementation, the stock renderer implementation and the factory, and writes the addresses into `contracts/deployments.<name>.json` from on-chain receipts. It is the same shape as `script/deploy.sh` for Surface and reads the same `script/env/<name>.env` for the chain, the RPC, the wallet and the deployer. The factory settings live in `script/env/tbd.env`: owner, fee recipient, 3%, three days.

```bash
DRY_RUN=1 bash contracts/script/deploy-tbd.sh sepolia
DEPLOYER_ACCOUNT=ripe0x bash contracts/script/deploy-tbd.sh sepolia
```

The first line simulates and writes nothing. The second deploys and asks for the keystore password once.

| What it does | Why |
| --- | --- |
| Checks the chain id against the name | A mainnet RPC under the name `sepolia` stops before anything is sent |
| Sends one transaction at a time (`--slow`) | The deployer is an EIP-7702 delegated account and takes only one in-flight transaction |
| Measures the chain's real creation gas and scales every gas limit by it | Sepolia has charged about 1,530 gas per byte of contract code since Glamsterdam (EIP-8037, October 6, 2026), about seven times what forge's local run may count. Left alone, every creation would run out of gas |
| Re-reads every receipt and every factory setting before writing the record | A simulation, a half sent broadcast or a wrong setting can never produce a record |
| Verifies the source when `VERIFY=1` and `ETHERSCAN_API_KEY` is set | On by default for Sepolia and mainnet. `VERIFY=0` skips it on Sepolia |
| On mainnet: needs a clean `main` equal to `origin/main`, takes no setting from the shell, and needs `TBD_MAINNET_ACK="rehearsed and reviewed"` | Mainnet comes after the rehearsal and an independent review |

A broadcast that stopped part way resumes with `bash contracts/script/deploy-tbd.sh sepolia --resume`.

Mainnet, only after the rehearsal and an independent review, from a clean `main`:

```bash
TBD_MAINNET_ACK="rehearsed and reviewed" DEPLOYER_ACCOUNT=ripe0x bash contracts/script/deploy-tbd.sh mainnet
```

The token implementation is 19 KB. Nothing that large from this repository has been deployed on Sepolia since Glamsterdam. At 1,530 gas per byte it needs about 30 million gas, above the 16.7 million a transaction could use before. EIP-8037 meters state creation apart so that a deployment this size fits. If a Sepolia node still refuses it, the script stops at the first transaction with the node's error and nothing else is spent.

### The Sepolia rehearsal

One script runs the whole rehearsal in steps: `contracts/script/tbd-sepolia-rehearsal.sh`. It deploys the factory through `deploy-tbd.sh`, creates projects through `DeployTBD.s.sol`, signs everything for real, uses seven different addresses, checks every result against chain state and stops on the first difference. It refuses mainnet.

You need Foundry, `jq`, `python3`, and the `ripe0x` keystore with Sepolia ETH. The `fund` step says how much, from the gas price at that moment: at 0.1 gwei about 0.15 ETH, and most of it comes back in the last step. The script asks for the keystore password each time the owner signs: `fund`, `factory`, `grace`, and three times in `settings`.

One sitting, about fifteen minutes, with nothing to wait for. Run these in order from the repository root:

```bash
bash contracts/script/tbd-sepolia-rehearsal.sh wallets
bash contracts/script/tbd-sepolia-rehearsal.sh fund
bash contracts/script/tbd-sepolia-rehearsal.sh factory
bash contracts/script/tbd-sepolia-rehearsal.sh grace
bash contracts/script/tbd-sepolia-rehearsal.sh create
bash contracts/script/tbd-sepolia-rehearsal.sh activate
bash contracts/script/tbd-sepolia-rehearsal.sh mint
bash contracts/script/tbd-sepolia-rehearsal.sh finalize
bash contracts/script/tbd-sepolia-rehearsal.sh stream
bash contracts/script/tbd-sepolia-rehearsal.sh complete
bash contracts/script/tbd-sepolia-rehearsal.sh after
bash contracts/script/tbd-sepolia-rehearsal.sh settings
bash contracts/script/tbd-sepolia-rehearsal.sh failed
bash contracts/script/tbd-sepolia-rehearsal.sh sweep
```

| Step | What it proves |
| --- | --- |
| `wallets` | Makes throwaway keystores for a creator, an artist, a payout address and two collectors. Test ETH only |
| `fund` | The owner sends test ETH to the creator, who passes it on |
| `factory` | The factory deploys through `deploy-tbd.sh` with the mainnet settings, and the record is written to `deployments.sepolia.json` |
| `grace` | Only the owner can set the exit grace, and never above its cap. Sets zero for the projects below, so nothing has to be waited for |
| `create` | A third party creates two projects for the artist through `DeployTBD.s.sol`. Each carries the factory's fee and grace, is inactive, and gives its creator no role |
| `activate` | The artist activates both and names the payout |
| `mint` | Early copies, one bought for someone else and counted against the recipient. The first project sells out |
| `finalize` | A sold out raise settles before its window ends: fee booked, stream starts, the advance reaches the payout to the wei |
| `stream` | An exit and a paid `burn` pay exactly the unstreamed part. A remint fills the open spot. A note and an artwork are set |
| `complete` | Only the artist can mark the work done. With a zero grace exits close in that block, days before the stream would have ended |
| `after` | The payout gets the rest, the fee recipient gets the fee, the public sale opens, the price moves, a copy burns for nothing, the artwork and renderer lock, and nothing is left in the contract |
| `settings` | The owner puts the grace back to three days and the project that exists keeps its own. Pause and resume |
| `failed` | The second project missed its minimum: no fee, and its copy refunds in full through `burn`. Its window is five minutes, which has passed by now |
| `sweep` | The throwaway wallets send what is left back to the owner |

`bash contracts/script/tbd-sepolia-rehearsal.sh status` shows the addresses and what has run. Everything is logged to `~/.tbd-sepolia-rehearsal/log.txt`. Commit `contracts/deployments.sepolia.json` afterwards: it holds the Sepolia factory.

A step that already ran sends nothing when run again. A step that stopped half way, for instance on a dropped connection, can be run again: every receipt is kept, so it sends only what is left and repeats every check.

The rehearsal runs a zero grace because the same code runs on both chains and a rehearsal should not take a day. Mainnet launches at three days. To watch a real grace run out on Sepolia, set `TBD_REHEARSAL_GRACE` to its length in seconds before the `grace` step: `complete` then leaves exits open and `after` waits for them to close.

The same script runs against a local node in CI (`contracts/script/test/tbd-rehearsal-anvil.sh`), once with no grace and once with an hour's grace and time moved forward, with steps killed half way and run again. `contracts/script/test/deploy-tbd-anvil.sh` covers the deploy script.

### Once: the factory, by hand

`deploy-tbd.sh` above is the way to deploy. Underneath it runs this forge script, shown here so the settings are visible:

```bash
cd contracts
TBD_FACTORY_OWNER=0xcb43078c32423f5348cab5885911c3b5fae217f9 TBD_FEE_RECIPIENT=0xea194A186EBe76A84E2B2027f5f23F81939c05AD TBD_FEE_BPS=300 TBD_EXIT_GRACE=259200 \
forge script script/DeployTBDFactory.s.sol --rpc-url https://sepolia.gateway.tenderly.co --account ripe0x --slow --broadcast
```

All four values are required and none has a default. A fee of zero and an exit grace of zero must be written out as `0`. The exit grace is in seconds. The script deploys the token implementation, the renderer implementation and the factory, prints the three addresses, and reads the factory back to check every setting.

### Per project

```bash
cd contracts
TBD_FACTORY="$FACTORY" \
TBD_NAME="Future Work" TBD_SYMBOL=FUTURE \
TBD_ARTIST="$ARTIST" \
TBD_EARLY_PRICE=50000000000000000 TBD_MIN_PUBLIC_PRICE=100000000000000000 \
TBD_MIN_COPIES=10 TBD_EARLY_LIMIT=20 TBD_CAP=30 \
TBD_WINDOW_LENGTH=604800 TBD_STREAM_LENGTH=31536000 \
TBD_ADVANCE_BPS=4000 TBD_ROYALTY_BPS="$ROYALTY_BPS" \
forge script script/DeployTBD.s.sol --rpc-url https://sepolia.gateway.tenderly.co --account ripe0x --broadcast
```

`$FACTORY` is the address the factory script prints. There is none yet. `$ARTIST` and `$ROYALTY_BPS` are the project's own. There is no payout setting: the artist names it when activating.

What the script does:

1. Reads every term from the environment, and the fee and the exit grace from the factory. A value that does not fit its type stops the script. It is never cut down to a different valid term. A fee or an exit grace in the environment is ignored
2. Prints the resolved terms and the fee before sending anything
3. Calls `create` on the factory: one transaction for the token and its renderer, already wired
4. Reads the project back and compares every term with what was asked for, checks the payout is still the artist, and checks the factory knows it
5. Stops there. It never activates

Then the artist, from the artist wallet:

1. Reads the printed terms against `cast call` on the token
2. Changes the renderer if they want
3. Calls `activate(payout)` with the address that should receive claims and royalties, or the zero address to be paid at the artist address

Optional values and their defaults are listed at the top of the script. Creating a project costs about 650k gas.

### A new implementation later

Deploy the new implementation, then have the factory owner call `setImplementation(newImplementation)`. Nothing else moves. The new implementation must accept the same `initialize(Terms, address)` call. If the terms themselves need to change shape, that is a new factory.

## Verify the source

Compiler settings are pinned in `contracts/foundry.toml`: solc 0.8.24, optimizer on, 200 runs, no `via_ir`. Verify the three shared contracts once. With `ETHERSCAN_API_KEY` set:

```bash
cd contracts
forge verify-contract "$IMPLEMENTATION" src/tbd/TBD.sol:TBD --chain sepolia --watch
forge verify-contract "$RENDERER_IMPLEMENTATION" src/tbd/TBDRenderer.sol:TBDRenderer --chain sepolia --watch
forge verify-contract "$FACTORY" src/tbd/TBDFactory.sol:TBDFactory \
  --chain sepolia --rpc-url https://sepolia.gateway.tenderly.co --guess-constructor-args --watch
```

The two implementations take no constructor arguments. Projects need no verification of their own: each is a standard minimal proxy, which explorers recognize and link to the verified implementation.

## Export the ABI

```bash
cd contracts
bash script/tbd-abi.sh
```

Writes `TBD.abi.json`, `TBDRenderer.abi.json` and `TBDFactory.abi.json` to `out/tbd-abi` with sorted keys and prints their sha256. The hashes depend only on the sources and the pinned compiler settings, so the same commit gives the same hashes on any machine. The frontend and `packages/abi` are not wired to these yet.

## Test

```bash
cd contracts
forge test --match-path 'test/tbd/**'
FOUNDRY_PROFILE=invariant FOUNDRY_INVARIANT_FAIL_ON_REVERT=true forge test --match-path 'test/tbd/invariants/*'
bash script/test/e2e-tbd-anvil.sh
python3 -I script/test/mutate-tbd.py .
python3 -I test/tbd/reference/gen_fixtures.py
```

The mutation run tries one targeted test file per mutant first, then every unit suite, then the invariant suites. A full run takes about 50 minutes on two cores. To split it, give a shard as the third argument on copies of the tree: `python3 -I script/test/mutate-tbd.py . "" 0/2` and `1/2`.

Results for the current commit are in the [reviewer brief](pnd-tbd-audit-brief.md).
