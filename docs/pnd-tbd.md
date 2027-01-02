# TBD

TBD is the product's name, not a placeholder. It was called Premint while it was being built, and the branch and some history still use that word.

Fund a future artwork. Collectors buy numbered early copies of a work that doesn't exist yet. If enough copies sell, settlement makes an advance available to the artist, books a fee and starts a stream. While the stream is running, the holder can give up an early copy for its remaining exit value. The same token becomes the finished work when the artist publishes it.

Delivery depends on the artist. The contract governs payments and deadlines. It cannot tell whether the artist made the work.

Built on `premint-v1`. Two local reviews checked selected financial and control flows at `d7a14bc`. A live Sepolia rehearsal ran on December 31, 2026 ([record](tbd-rehearsal-sepolia-2026-12-31.md)). The launch audit remains outstanding. See the [reviewer brief](pnd-tbd-audit-brief.md), [deployment settings](#deploy) and [decision history](https://github.com/ripe0x/pin/issues/448).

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
| `contracts/test/tbd/reference/` | The author's integer reference model (`tbd_model.py`) and the script that prints the fixture values (`gen_fixtures.py`) |
| `contracts/script/test/e2e-tbd-anvil.sh` | Full lifecycle against a local node through the factory and both deploy scripts, including an implementation swap |
| `contracts/script/test/mutate-tbd.py` | Curated mutation run |

TBD does not depend on Surface. Each project is a standalone ERC721 with no admin besides the artist and no way to change its code.

## The deal, from each side

**Artist.** Review the price, minimum, live edition cap and stream length before you activate. Choose where the money goes. Once someone settles a successful raise, you can claim the advance. The rest accrues over time after the fee. Publish whenever you're ready. Calling `complete()` can shorten the time left for exits. Publishing alone never changes the deadline.

**Collector.** A failed raise entitles the current holder to the full early price. On a successful raise, only the part left in the stream is available to recover. Giving up the copy ends your ownership. The artist can mark the work complete before publishing anything. Check the project's grace period before buying and the actual deadline once the stream starts. Public sale copies carry no exit value.

## What a collector can rely on at mint

These rules apply to projects running this version of TBD. Check the implementation as well as the project terms.

| Promise | How it is enforced |
| --- | --- |
| The artist at activation consented | The current artist must call `activate` before minting can begin. The artist role can change before or after that call |
| The artist controls the payout | `activate(payout)` sets it. The current artist can change it later, including for amounts already accrued but unclaimed |
| A failed raise refunds in full | After settlement each current holder can recover the whole early price per copy |
| Completion can shorten the stream | Exits end at the earlier of the original deadline and completion plus the project's own `exitGrace`. This can be zero |
| The public sale will not undercut the early price | `minPublicPrice` is at least `earlyPrice`, and the public price can never be set below it, at opening or later |
| Nobody pays a price they did not send | Every mint takes the exact price or reverts, so a price change that lands first refuses the mint instead of overcharging |
| The sale terms are fixed | The early price, public price floor, fee and timing rules are set at creation. The artist can move the public price within those terms |
| The code never changes | A project is a minimal proxy that hard codes its implementation. Nobody can swap it, the factory owner included |
| The artist cannot take what holders can still exit for | `claimable` is computed after holders, always |

**What happens during grace?** The stream keeps running on its original curve. At the deadline the remaining exit value drops to zero and the artist can claim the balance. The artist can call `complete()` as early as the block that settles the raise. You might never see the work before exits close.

Suppose 12 early copies sell for 0.05 ETH each. With a 40% advance, a 3% fee and a 365-day stream, the 0.6 ETH raised covers a 0.24 ETH advance, a 0.018 ETH fee and a 0.342 ETH holder reserve. If the artist marks the work complete immediately, the project has three days of grace and nobody exits, the amounts change as follows.

| Time since settlement | Artist's cumulative entitlement (ETH) | Available per early copy (ETH) |
| --- | ---: | ---: |
| Settlement | 0.24 | 0.0285 |
| One day | 0.240936986301369852 | 0.028421917808219179 |
| Twelve seconds before the deadline | 0.242810828767123284 | 0.028265764269406393 |
| Deadline | 0.582 | 0 |

If all 12 copies exit immediately instead, holders receive 0.342 ETH in total. The artist keeps the 0.24 ETH advance and the 0.018 ETH fee remains payable to the fee recipient. All figures exclude gas.

## Terms

Every term is fixed when the project is created and can never change.

| Term | Meaning |
| --- | --- |
| `earlyPrice` | Wei per early copy. Exact payment only |
| `minCopies` | Early copies needed for the raise to succeed. One person, including the artist, can buy multiple copies subject to the wallet limit |
| `earlyLimit` | Max early copies. Zero means an uncapped window |
| `cap` | Maximum copies live at once. For an uncapped window, it starts at zero and a successful `finalize` sets it to early copies sold plus `publicAllotment` |
| `windowStart`, `windowLength` | The scheduled start, and how long the early mint runs. The window opens at the scheduled start or at activation, whichever is later, and always runs its full length from there |
| `streamLength` | Seconds over which the locked part streams |
| `exitGrace` | Maximum seconds exits can remain open after `complete`. Set at creation from the factory's current setting. Three days at launch, configurable from zero to 30 days for later projects |
| `advanceBps` | Share of the price the artist can claim at once |
| `feeBps`, `feeRecipient` | Share of every primary sale booked as a fee: each early copy at a successful finalize, each remint, each public copy as it sells. At most 10% (`MAX_FEE_BPS`). Zero allowed |
| `minPublicPrice` | Floor for the public sale price. At least `earlyPrice`. Equal keeps the artist free to price the public sale the same. Higher promises early collectors a discount |
| `maxPerAddress` | Lifetime primary mints per receiving address across every mint path. Zero means no limit |
| `royaltyBps` | EIP2981 rate. The receiver follows the payout address |

Bounds: the window and the stream are each at most 100 years, the scheduled start at most 100 years out, the early price and the public allotment at most uint128, the fee at most 10%, the royalty at most 50%. The advance and fee rates together must be below 100%.

Per early copy: `advance = price * advanceBps / 10000`, `fee = price * feeBps / 10000`, `locked = price - advance - fee`. The locked part is what streams, and the most an exit can ever pay.

## Lifecycle

| State | Enters when | What can happen |
| --- | --- | --- |
| Inactive | Creation | The current artist can review terms and call `activate(payout)`. Nobody can mint or finalize |
| Pending | Activation before the scheduled start | The artist can still manage the project. Early minting waits for the start |
| Open | The later of the scheduled start and `activate` | `mint`, `mintTo` |
| Closed | The window passes, or a capped early limit sells out | `finalize` |
| Failed | `finalize` with fewer than `minCopies` | A holder can `refund` or `burn` for the full price, or use `refundBatch` for copies they own |
| Streaming | `finalize` with enough copies | `exit`, `burn`, `remint`, `claim`, `complete`, `openPublic`, `setPublicPrice`, `mintPublic` |
| Ended | The project reaches `streamEnd` | Claims, public sales and zero-value burns remain available. Exits and remints have closed |

`remint` and `mintPublic` each have a recipient form too, `remintTo` and `mintPublicTo`. See [Buying for someone else](#buying-for-someone-else).

**Settlement requires a transaction.** Anyone can call `finalize()` after `windowEnd`, or immediately if the early limit sells out. Reaching the minimum alone does not close the sale. Until someone finalizes, the money stays in escrow. No stream starts, no fee accrues and no refund can be paid. A successful stream starts at finalization, even if the window closed weeks earlier.

Show a closed campaign awaiting settlement separately from a settled campaign. Offer the public action to finalize funding or enable refunds. Anyone can later call `claim()` and `claimFee()` to pay the designated addresses. Callers pay gas and earn no reward for settling or distributing funds.

## Activation

Anyone can name an artist when creating a project. Creation alone shows no consent. The current artist can nominate a successor with `transferArtist`, and the successor takes over by calling `acceptArtist`. This can happen before activation. Only the artist at activation can open the project, once.

The payout defaults to the original artist. The artist can call `setPayout` even before activation. Then `activate(payout)` replaces the previous choice, with zero meaning the activating artist. A handover changes who controls the project and leaves the payout in place. Show the existing payout during a handover. Changes redirect future claims, including unclaimed earnings, and update the royalty receiver.

Before activation, review the terms and renderer onchain. To see who agreed, compare the artist in `ProjectCreated` with the artist in `Activated`. The latter also records the payout and renderer at activation. Read `artist()` and `payout()` for the current addresses.

A future scheduled start is kept. If activation comes later, the window runs from activation for the full scheduled length unless it sells out first.

Copies can be transferred in any state. The current holder owns any right to exit or receive a refund.

## Money

The early escrow is recorded in `held`. Before settlement and on failure, the artist can claim nothing. On failure, the full early price stays reserved for each live copy until its refund.

`refundBatch(tokenIds)` is holder only, like `refund`. Every live copy in the batch must belong to the caller or the whole transaction reverts. Missing, already refunded and duplicate ids are skipped. Other people cannot push refunds to holders or pay the gas for them through this function. An unclaimed refund stays reserved without expiry.

After successful settlement, each live early copy has the same exit value during the stream. Integer division rounds the accrued amount down.

`exitValue = locked - locked * (now - streamStart) / streamLength`

At and after `streamEnd`, `exitValue` is zero. The artist's claim on a successful project is what remains after reserving every live early copy's exit value, plus public proceeds.

`claimable = held - liveEarly * exitValue + publicProceeds`

The advance becomes claimable at successful settlement. The payout address receives it when someone calls `claim`.

| Action | Effect on the ledger |
| --- | --- |
| `mint`, `mintTo` | `held += price * quantity` |
| `finalize`, success | The fee moves from `held` to `feeOwed`. No external call |
| `refund`, `refundBatch` after failure | Each refunded copy burns and its full price leaves `held` for the current holder |
| `exit` | The copy is burned, `held -= exitValue`, the holder is paid |
| `burn` | Pays exactly `valueOf`: an exit while streaming, a refund after a failed raise. A copy worth nothing is destroyed and no ledger value moves |
| `remint`, `remintTo` | `feeOwed += fee`, `held += price - fee` |
| `claim` | The artist's residual and the public proceeds go to the payout address |
| `claimFee` | The booked fee goes to the fee recipient |
| `mintPublic`, `mintPublicTo` | `feeOwed += fee`, `publicProceeds += payment - fee`. Never enters `held` |
| `setPublicPrice` | None. It changes the price and the fee per copy for later public mints only |

A remint costs the full early price even just before the deadline. The replacement copy has the same remaining exit value as other early copies. After reserving that amount and the fee, the advance and the share already streamed become claimable by the artist.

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

* The fee on early copies is booked at successful settlement. Remints and public copies book their fee at purchase. Delivery has no effect on fees
* A collector who exits gets the unstreamed locked part back. The advance and the fee on that copy stay where they went
* The fee is a term of the project, not a referral. It applies wherever the mint happens. The factory sets it for every project it creates, and the artist accepts it by activating. An artist who clones the implementation themselves, outside the factory, can set a fee from zero to 10%, subject to the combined rate limit. Such a project is not one the factory knows

## Ending the stream

The original end is `streamStart + streamLength`. If the artist marks the work complete, the end becomes `min(original end, completedAt + exitGrace)`. The launch setting is three days. Each project keeps the grace it received at creation.

`complete()` is the artist saying the work is done. It is its own call. It reads nothing from the renderer and changes nothing about the art, so publishing an image, swapping a renderer or locking the artwork never ends exits by accident, and ending exits never touches the art.

* Artist only, once, never undone. `completedAt` records the moment
* The call moves no ETH. If less than the grace period remains, the original end stands. After expiry the call only records completion
* With zero grace, exits close immediately on completion. The factory owner can set a grace from zero to 30 days for future projects
* Completion requires successful funding and no proof of publication. There is no delivery deadline or required update

Show the publication state separately from the artist's declaration. Before purchase, display the project's `exitGrace()`. During the stream, show `valueOf(id)` beside the exact `streamEnd()` and update the deadline on `Completed`. Exits require inclusion before this timestamp.

The exit covers the wait for the work. It gives no guaranteed time to judge the finished piece.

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

* Live supply counts the early and public copies still in circulation. Once set, `cap` limits this number. It does not limit lifetime sales, revenue or the highest token id
* Open remint spots are early copies sold in the window minus live early copies, while remint is open. Unsold early capacity never becomes a remint spot
* Remint closes when the public sale opens or the stream ends, whichever comes first
* Public capacity is `cap` minus live supply. An exit or a burn after the public sale opens frees a public slot, whichever kind of copy it was
* Ids start at 1 and only go up. A burned id is never used again, so with remints or exits the highest id can exceed `cap`
* Every id below the first public id is an early copy. `isEarly(id)` reads this onchain

## Buying for someone else

Every mint path has a recipient form: `mintTo(quantity, recipient)`, `remintTo(recipient)` and `mintPublicTo(quantity, recipient)`. The caller pays, the recipient gets the copies, and each returns the first id minted. Everything else is identical to `mint`, `remint` and `mintPublic`: the same checks, the same price, the same ledger entries.

They exist because the plain forms mint to the caller. A contract that buys through `mint`, such as a checkout, a relayer or another protocol's account, ends up holding the copy itself, and if it has no way to move tokens the copy is stranded. Through the recipient form the copy goes straight to the person.

* The wallet limit counts against the recipient, not the payer. So someone can spend another address's allowance, but only by paying full price for a copy that address then owns. Transfers and burns never restore the recipient's lifetime allowance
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

For a holder who wants ETH, offer `exit` during streaming or `refund` on failure. Both refuse a zero-value burn. Show a separate confirmation for `burn` explaining that it permanently destroys the token and can pay zero. Value depends on when the transaction is included.

A burn that pays emits `Exited` or `Refunded`, the same as the call it stands for. A burn for nothing emits `Burned`. A burned copy frees its spot: an early one returns to the remint pool while remint is open, and either kind adds to public capacity.

An approved operator cannot burn. It has to take the copy by transfer first.

## Working with a marketplace

TBD implements ERC721, ERC165 and ERC2981. Consider these points when a marketplace takes custody or enforces royalties.

* The exit travels with the token. While a copy sits in a market's escrow the seller cannot exit it, and whoever buys it can. A listed copy keeps losing exit value while it waits
* After a failed raise, refunds are holder only too. The market must return the copy to its beneficiary or explicitly call a refund itself. A third party cannot burn a custodied copy through `refundBatch` and force ETH into custody
* `valueOf` quotes the current redemption amount. It can change before a purchase or exit lands
* Where the royalty is enforced, it is paid to the payout address. If that market credits royalties to a balance that only the credited address can withdraw, the payout address must be a wallet or a contract that can make that call

Every project created from one implementation has the same code hash, the 45 byte proxy. A market that pins a collection's code hash is pinning something that can never change for that project.

## Artwork

The token holds a renderer address. `tokenURI` and `contractURI` delegate to the renderer. With no renderer set, both functions return Base64-encoded JSON data URLs. The collection name is preserved and each token name includes its number, for example `Future Work #1`.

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
* The artist can shorten the stream after funding. The project may reach its natural end before the grace period runs out
* It does not check that anything was made before `complete` is called
* It does not stop a creator from choosing odd terms. Activation means the artist accepted them, not that they are good
* It does not stop an artist from selling more copies somewhere else, outside this contract and its fee
* The wallet limit is per receiving address and does not stop someone using many addresses. Anyone can use up an address's allowance by buying copies for it at full price
* `burn` will destroy a copy that is worth nothing, for nothing. `exit` will not
* The minimum counts copies sold. It says nothing about how many independent collectors participated
* There is no pause and no rescue function. ETH forced into the contract outside its functions stays there

## The factory

The factory starts paused. No one, including the owner, can create a project until the owner calls `setPaused(false)`. Creation then opens to everyone. Pausing again stops future creation only. A project created earlier can still activate and accept funds. A cap on one project leaves other projects unrestricted.

1. **Creates projects.** `create(terms)` clones the token and its stock renderer, sets every term, wires the two together, and emits `ProjectCreated(project, artist, creator, renderer, implementation)`. Anyone can call it for any artist. The caller gets no role and cannot set the payout. The project stays inactive until the artist calls `activate(payout)`
2. **Records provenance.** `isProject(address)` and `implementationOf(address)` identify projects created by this factory and the code each uses. An indexer can discover them from `ProjectCreated`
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

The [Sepolia factory](https://evm.now/address/0xB80E364F66938E315E2f124d2BBf140D8c0c59a7?chainId=11155111) deployed paused from `4c31a27b`. The [deployment record](../contracts/deployments.sepolia.json) lists all three creation transactions. The [mainnet deployment record](../contracts/deployments.mainnet.json) also exists. Verify live settings before operating either factory. For a new product rehearsal use the [isolated minute based flow](tbd-fast-rehearsal.md).

The project records these settings for mainnet. Verify them before any broadcast. Recording them here does not authorize deployment.

| Setting | Value |
| --- | --- |
| Factory owner | `0xcb43078c32423f5348cab5885911c3b5fae217f9` (ripe0x.eth) |
| Fee recipient | `0xea194A186EBe76A84E2B2027f5f23F81939c05AD` |
| Fee | 3% (`300` bps) on every primary sale |
| Exit grace | Up to 3 days (`259200` seconds) after completion, bounded by natural expiry |
| Exit grace cap | 30 days, in the token and mirrored in the factory. No floor: the owner can set zero. Raising the cap takes a new implementation and a new factory |
| Timelock | None. The owner is a single address and its settings apply to the next project created |
| Royalty | Not a factory setting. Each project sets its own `royaltyBps` |

### The deploy script

`contracts/script/deploy-tbd.sh <anvil|sepolia|mainnet>` deploys the token implementation, the stock renderer implementation and the factory, and writes the addresses into `contracts/deployments.<name>.json` from on-chain receipts. It is the same shape as `script/deploy.sh` for Surface and reads the same `script/env/<name>.env` for the chain, the RPC, the wallet and the deployer. The factory settings live in `script/env/tbd.env`: owner, fee recipient, 3%, three days.

```bash
DRY_RUN=1 bash contracts/script/deploy-tbd.sh sepolia
DEPLOYER_ACCOUNT=ripe0x bash contracts/script/deploy-tbd.sh sepolia
```

The first line simulates without broadcasting or writing a deployment record. The second spends Sepolia ETH and deploys a **new** factory. Skip both commands when rehearsing with the recorded factory. Use the same reviewed checkout, dependency revisions and Foundry profile throughout. Use credential-free RPC endpoints. Public transactions require owner authorization.

The wrapper checks chain and signer, simulates and broadcasts sequentially. It measures creation gas against the selected node unless you supply an explicit percentage with `GAS_ESTIMATE_MULTIPLIER`. Failed measurement stops the deployment. It compares the three creation transactions with the build and constructor settings, reads the mined receipts, checks the deployed runtime bytes against the local artifacts, and reads the factory settings before writing the deployment record. `tbdFactoryDeployBlock` is the earliest of the three receipts. Use the factory receipt for the exact factory creation block. Explorer source verification is separate.

**Recovery.** Keep the original `broadcast/DeployTBDFactory.s.sol/<chain-id>/` folder, including the in-flight journal and Forge run. The journal pins the chain ID, Git revision and SHA-256 digest of each of the three compiled artifact files. Preserve those exact files in `contracts/out/` and Forge's local cache. A missing or mismatched build identity stops recovery. Earlier journals without this information require manual reconciliation. Check the intended chain, signer, transaction hashes, nonces and receipts before resuming. Use the original settings and account with `bash contracts/script/deploy-tbd.sh sepolia --resume`. The wrapper stops on pending transactions, missing evidence or mismatches. If all three transactions mined, it verifies and records them without resending. If only a prefix mined, review the remaining unsigned calls before authorizing a resume. Resolve any ambiguity on chain before another attempt. Never clear the journal to force a retry. Check explorer verification independently after recovery.

Mainnet requires clean `main` equal to the fetched `origin/main`, the configured settings, a completed review and rehearsal, and separate authorization. Deployment and recovery both require `paused() == true` before recording the factory. Neither opens creation.

If mainnet recording stops after writing `deployments.mainnet.json` but before archiving the journal, leave that file unstaged. The only permitted change is the exact record reconstructed from the committed version and all three verified creations. In this case `--resume` can only check the record and archive the journal. It cannot broadcast. Both Surface and TBD preserve the other protocol's deployment hashes.

Run the mainnet deployment only after the rehearsal and an independent review, from a clean `main`.

```bash
TBD_MAINNET_ACK="rehearsed and reviewed" DEPLOYER_ACCOUNT=ripe0x bash contracts/script/deploy-tbd.sh mainnet
```

The token implementation is about 19 KB. Keep the real creation gas estimates, limits and mined costs from Sepolia. Anvil cannot establish inclusion or cost on a public chain.

### Empty Mount on mainnet

The recorded mainnet factory starts with the stock renderer. `contracts/script/tbd-mount.sh` deploys the [Empty Mount](../contracts/mount/README.md) through `DeployTBDMount.s.sol`, the same creation path the Sepolia rehearsal used, and guards it with the same receipt checker. It never edits the factory while deploying.

```bash
bash contracts/script/tbd-mount.sh plan
bash contracts/script/tbd-mount.sh deploy
bash contracts/script/tbd-mount.sh point
```

`plan` simulates, measures creation gas on the node and refuses unless the deployer's balance covers the expected gas at a quarter above the current base fee. Forge's printed estimate reserves every gas limit at twice the base fee; only gas used is charged. `deploy` signs 14 creations with one keystore prompt and `--slow`, checks every receipt and runtime against the build, renders the preview fixture through the new engine, then writes `tbdMount*` fields and `txHashes.tbdMount` into the mainnet record. After an interruption use `resume`: it accepts a creation Forge left pending only once the chain shows it mined, and stops on anything sent but unmined. `verify` submits Plain, Repeat, Outline and the renderer to Etherscan. The ten glyph pages hold data and cannot be verified. `point` is a separate owner transaction, `setRendererImplementation`. It applies to projects created afterwards and can be pointed back to the stock renderer. Deploy and point require clean `main` equal to the fetched `origin/main`; only the record may differ after the creations mine.

`bash contracts/script/test/tbd-mount-fork.sh` rehearses all of this on a private Anvil fork of mainnet: an underfunded refusal, an interrupted batch and its resume, pointing twice, and a project created through the real factory whose token image matches the web preview fixture. The fork run at block 26764526 used 66,120,293 gas for the 14 creations and 33,367 for `setRendererImplementation`. Sepolia charged about seven times more for the same creations after Glamsterdam (EIP-8037). Re-run `plan` before signing in case mainnet prices creation differently by then.

### Opening creation

Check the deployment record, chain, factory address, implementations, owner, fee and grace. Confirm `paused() == true` and `projectCount() == 0` before the first opening. When ready to accept public projects, the factory owner signs a separate `setPaused(false)` transaction with zero ETH. Verify the receipt, the factory's `PausedSet(false)` event and `paused() == false` before creating a project. The owner can pause new creation again with `setPaused(true)`. Existing projects continue independently.

### The Sepolia rehearsal

The original contract script below expects zero existing projects. The recorded factory already has projects. For the application use [the fast rehearsal](tbd-fast-rehearsal.md) instead.

Start with `factory --existing` in a fresh rehearsal directory. On Sepolia the `factory` step always reads the recorded deployment. It never signs, deploys or resumes a deployment. On private Anvil, `--existing` selects the same checks instead of a fresh local deployment. The script refuses mainnet.

Have the matching default-profile build artifacts in `contracts/out/`. The script checks the chain, all three successful creation receipts and their sender, addresses, first block and runtime bytecode. It verifies the factory owner, token and renderer implementations, fee recipient, 3% fee, three-day grace, paused creation and zero projects. An active deployment journal or a mismatch stops the step before funding. Resolve it before continuing.

Project creation uses the gas multiplier from the factory’s archived deployment journal. On a checkout without that archive, supply a reviewed percentage through `GAS_ESTIMATE_MULTIPLIER` on the factory step. The recorded Sepolia deployment used `894`. Confirm current gas estimates before signing. The script saves the multiplier and verified addresses in the rehearsal directory.

Use Foundry, `jq` and Python 3. The rehearsal uses **two existing Foundry accounts** with interactive signing.

| Signer | Actions |
| --- | --- |
| `ripe0x` | Owns the factory, creates both projects, acts as artist and receives payouts. Buys early copy 2 and public copy 6 for the collector. |
| Local dev account | Collects all copies, triggers settlement and claims, exits, remints, burns and receives the failed campaign refund. |

The fee recipient remains a separate address and never needs to sign. The collector cannot be the owner or fee recipient. The collector triggers artist claims so payout checks can measure the full amount without deducting the signer's gas. The live run checks the collector's permissions and gifted copies. Separate creator, artist and payout roles and transfers between collectors remain covered by local contract tests.

Use a fresh private `TBD_REHEARSAL_DIR` for each pair of projects. The default is `~/.tbd-sepolia-rehearsal`. The script rejects older multi-wallet state. At `wallets`, set `TBD_COLLECTOR_ACCOUNT` to the local Foundry account name. Keep credentials out of the shell command. The script checks the owner and records the collector's account name, address and starting balance for retries. Keep both accounts idle outside the rehearsal while signing and checking balance changes.

The default funding transfer is the larger of 0.025 Sepolia ETH and 0.006 ETH for collector purchases plus 15 million gas at the current price. The owner also pays 0.004 ETH for gifts and its own gas. An optional `TBD_REHEARSAL_FUND` in wei must cover collector purchases and gas. The sweep returns only unused funding after accounting for purchases, verified exits, the full refund and collector gas. It leaves a gas reserve and excludes unrelated deposits. Keep every receipt until the sweep finishes.

The default stream lasts seven days. Complete the first project while more than three days remain. The script exercises a paid exit after completion. Wait until the printed cutoff before finishing `after`. If the script reports time remaining, repeat that step later. The short project stays open for **30 minutes from activation**. Its purchase is the fourth transaction in `mint`. Have both signers ready before activating it.

Run one step at a time from the repository root, reviewing signatures and results before proceeding.

```bash
bash contracts/script/tbd-sepolia-rehearsal.sh factory --existing
TBD_COLLECTOR_ACCOUNT=your-local-account-name bash contracts/script/tbd-sepolia-rehearsal.sh wallets
bash contracts/script/tbd-sepolia-rehearsal.sh fund
bash contracts/script/tbd-sepolia-rehearsal.sh grace
bash contracts/script/tbd-sepolia-rehearsal.sh unpause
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
| `factory --existing` | Verifies the recorded deployment before funding and saves its addresses and gas multiplier locally |
| `wallets` | Verifies `ripe0x` and a distinct collector, then records the collector’s starting balance |
| `fund` | Funds the collector directly in one transfer |
| `grace` | Records the stream and grace for both projects and sets the factory grace |
| `unpause` | Confirms zero projects and rejects a non-owner opening. The owner signs `setPaused(false)`. The script checks the event and the new state |
| `create` | Checks two mined creation events, all three shared runtimes, both proxy targets per project, renderer wiring, terms and inactivity |
| `activate`, `mint` | The artist names the payout. The first project sells out. The second receives one purchase |
| `finalize`, `stream` | Settlement, advance, paid exit and burn, remint and publication |
| `complete` | Tests the earlier of natural expiry and completion plus grace. For positive grace the collector exits the reminted copy 4 for its remaining value |
| `after` | Verifies expiry, final claims, public repricing, zero-value burn, both locks and zero project balance |
| `settings` | Restores the launch grace, checks existing terms, pauses creation and verifies both projects by address. Creation stays paused |
| `failed` | Checks a full refund with zero fee after the second window ends |
| `sweep` | Checks creation is paused before and after returning the unused allowance to `ripe0x` |

Use `bash contracts/script/tbd-sepolia-rehearsal.sh status` for progress. Preserve the directory, the Forge broadcast files and the chain record. A saved receipt allows a step to replay its checks at the original block. If a send was started but no receipt was saved, stop and reconcile it against the wallet and chain. Do not assume a dropped connection means a transaction failed. Project recovery checks the creator nonce and the latest creation receipt before accepting the project. If the evidence is missing, stop before signing anything else.

For alternative runs, set `TBD_REHEARSAL_STREAM` and `TBD_REHEARSAL_GRACE` in seconds before `grace`. CI advances time on a private Anvil node and covers three cases.

| Stream | Grace | Expected result |
| --- | --- | --- |
| 3 days | 0 | Exits close in the completion block |
| 7 days | 3 days | Completion shortens the stream and leaves three days |
| 3 days | 3 days | With time elapsed before completion, the original end comes first |

### Per project

Confirm that the factory owner has opened creation before running the project script.

```bash
cd contracts
export TBD_FACTORY="$FACTORY" \
TBD_NAME="Future Work" TBD_SYMBOL=FUTURE \
TBD_ARTIST="$ARTIST" \
TBD_EARLY_PRICE=50000000000000000 TBD_MIN_PUBLIC_PRICE=100000000000000000 \
TBD_MIN_COPIES=10 TBD_EARLY_LIMIT=20 TBD_CAP=30 \
TBD_WINDOW_LENGTH=604800 TBD_STREAM_LENGTH=31536000 \
TBD_ADVANCE_BPS=4000 TBD_ROYALTY_BPS="$ROYALTY_BPS"
forge script script/DeployTBD.s.sol --rpc-url https://sepolia.gateway.tenderly.co --account ripe0x --broadcast
```

`$FACTORY` is the address the factory script prints. There is none yet. `$ARTIST` and `$ROYALTY_BPS` are the project's own. There is no payout setting: the artist names it when activating.

The Forge simulation checks the terms and wiring. Independently check the mined transaction before activation. Keep the same exported inputs and supply the approved creator, implementations, fee recipient, fee and grace. With the launch settings on Sepolia, run the following from `contracts/`. Set `CREATOR` to the address that signed the creation transaction. Use the actual creation transaction hash.

```bash
CHAIN_ID=11155111 RPC_URL=https://sepolia.gateway.tenderly.co \
TBD_CREATOR="$CREATOR" TBD_IMPLEMENTATION="$IMPLEMENTATION" \
TBD_RENDERER_IMPLEMENTATION="$RENDERER_IMPLEMENTATION" \
TBD_FEE_RECIPIENT="$FEE_RECIPIENT" TBD_FEE_BPS=300 TBD_EXIT_GRACE=259200 \
python3 script/tbd-receipts.py project "$CREATION_TX"
```

The verifier prints the token and renderer addresses only after confirming the receipt, factory event, deployed code, clone targets, project terms and initial state. Check these addresses against the intended project. After any implementation change use the corresponding reviewed build.

The artist then uses their own wallet for the following steps.

1. Checks the approved terms against `cast call` on the token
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

The two implementations take no constructor arguments. Each project has two minimal proxies. Check both against the expected targets before activation, even when an explorer recognizes them.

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
bash script/test/deploy-tbd-anvil.sh
bash script/test/tbd-rehearsal-anvil.sh
python3 -I script/test/mutate-tbd.py .
python3 -I test/tbd/reference/gen_fixtures.py
```

The mutation run tries one targeted test file per mutant first, then every unit suite, then the invariant suites. A full run takes about 50 minutes on two cores. To split it, give a shard as the third argument on copies of the tree: `python3 -I script/test/mutate-tbd.py . "" 0/2` and `1/2`.

See the [reviewer brief](pnd-tbd-audit-brief.md) for prior runs, their scope and their limits.

### Sepolia collector rehearsal

The creation confirmation links to `/tbd/<project address>`. Build web with
`NEXT_PUBLIC_USE_SEPOLIA=1`. Set `NEXT_PUBLIC_SEPOLIA_RPC_URL` to a client-safe
Sepolia endpoint if overriding the default. The server may separately use
`TBD_SEPOLIA_RPC_URL`. Share metadata and the PNG at `/tbd/<project address>/share`
use the campaign title, artist identity and pending edition image.

Set `TBD_SEPOLIA_RPC_URL` on the worker to enable the independent Sepolia cursor
(migration 034). The worker follows the factory from block 12444639, stores
finalized transfers and notes, and needs historical logs in 2,000 block ranges.
The holder panel verifies IDs against current ownership and value. New transfers
can take until finality and the next sync to appear. Until then, enter the token
number or use the receipt on the device where it was collected. The history
endpoint returns up to 100 indexed tokens and the 100 latest notes.

Rehearse with two campaigns on Sepolia. On one, collect below the minimum,
settle after closing, then return the copy for its full price. On the other,
reach the minimum, check continued availability until close or sellout, settle,
transfer one copy, verify the new holder's refund and return it while streaming.
Check a reopened spot, a public sale copy with no refund, a note, and artwork
publication independently from completion. Verify the original link throughout.
Never use mainnet funds for this rehearsal.

### Rehearsing the campaign flow

Use the Sepolia build. Apply migrations 034 through 036 before starting the history worker with `TBD_SEPOLIA_RPC_URL`. Restart it after the migration. The activity migration replays the factory history once. Totals and alerts use finalized events, so they can lag the balances read directly from the campaign. Review onchain prices, exits, and the remaining capacity before sending a transaction. A wallet may finalize a closed sale. The worker has no signing key.

Set `NEXT_PUBLIC_TBD_EXAMPLES` to up to three comma separated Sepolia campaign addresses with the stock SVG mount. Hosted uploads require a server only `TBD_PINATA_JWT`. Artists can also supply a media URL or their own temporary Pinata credential. The hosted upload requires an artist signature over the project, image digest, and timestamp.

Email is optional. Keep the alert listener on a private network. Set `TBD_ALERT_PORT`, `TBD_ALERT_ORIGIN` (public HTTPS web origin), `TBD_RESEND_KEY`, `TBD_ALERT_FROM` (verified sender) and a random `TBD_ALERT_SECRET` on the worker. Set `TBD_ALERT_ENDPOINT` to the authenticated private listener URL, the same server only secret, and `NEXT_PUBLIC_TBD_ALERTS=1` on web. Keep the secret out of client builds. Test with a dedicated inbox. Verify confirmation, an artist note, completion, the deadline warning, and unsubscribe. The worker only emails confirmed subscriptions. Confirmation links expire after 24 hours. Calendar downloads are snapshots and do not sync deadline changes.
