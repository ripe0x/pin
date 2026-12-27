# PND Premint

Fund a future artwork. Collectors buy early copies of a work that does not exist yet. If a minimum is met, the artist can claim an advance at once and the rest of the money streams to them. Until it has streamed, the holder of an early copy can burn it and take back whatever has not. The same token becomes the finished artwork.

Delivery is trust. Nothing in the contract can force the artist to make the work. What the contract does guarantee is the money: who can take what, and when.

Status: built and tested on branch `premint-v1`. Not deployed. Not audited. Spec and decision history are in issue #448. The reviewer brief is [pnd-premint-audit-brief.md](pnd-premint-audit-brief.md).

## Where it lives

| Path | What |
| --- | --- |
| `contracts/src/premint/Premint.sol` | The token and all of the money. One contract per project |
| `contracts/src/premint/PremintRenderer.sol` | Stock renderer: project card before the artwork, the artwork after |
| `contracts/src/premint/interfaces/` | `IPremint` (terms, events, errors) and `IPremintRenderer` |
| `contracts/script/DeployPremint.s.sol` | Deploys a project from environment values |
| `contracts/test/premint/` | Unit, fixture, reentrancy, renderer, deploy and invariant tests |
| `contracts/test/premint/reference/` | Independent integer model (`premint_model.py`) and the script that prints the fixture values (`gen_fixtures.py`) |
| `contracts/script/test/e2e-premint-anvil.sh` | Full lifecycle against a local node through the deploy script |
| `contracts/script/test/mutate-premint.py` | Curated mutation run |

Premint does not depend on Surface. It is a standalone ERC721 with no proxy, no factory and no admin besides the artist.

## The deal, from each side

Artist: set an early price, a minimum, an edition size and a stream length. If the minimum is met you can claim the advance at once and the rest streams to you. Publish whenever. When you are done, call last call, and after the notice period what is left is yours. Nobody can make you show work or hit a date.

Collector: pay the early price for a numbered copy. If the raise falls short you get everything back. After that you can burn the token for whatever has not streamed, until the stream ends. The token is the artwork when it arrives.

## Terms

Every term is fixed in the constructor and can never change.

| Term | Meaning |
| --- | --- |
| `earlyPrice` | Wei per early copy. Exact payment only |
| `minCopies` | Early copies needed for the raise to succeed |
| `earlyLimit` | Max early copies. Zero means an uncapped window |
| `cap` | Max live copies. In uncapped mode it is fixed at finalize as early copies sold plus `publicAllotment` |
| `windowStart`, `windowLength` | When the early mint opens and for how long |
| `streamLength` | Seconds over which the locked part streams |
| `advanceBps` | Share of the price the artist can claim at once |
| `feeBps`, `feeRecipient` | Share of the price booked as a fee on success. Zero allowed |
| `noticeLength` | Seconds between `lastCall` and the end of exits. Zero allowed |
| `minPublicPrice` | Floor for the public sale price |
| `maxPerAddress` | Lifetime primary mints per address across every mint path. Zero means no limit |
| `royaltyBps` | EIP2981 rate. The receiver follows the payout address |

Bounds: the window and the stream are each at most 100 years, the price and the public allotment at most uint128, the royalty at most 50%. They exist so that `finalize` can never revert on an accepted set of terms, since a raise that cannot finalize can never refund.

Per early copy: `advance = price * advanceBps / 10000`, `fee = price * feeBps / 10000`, `locked = price - advance - fee`. The locked part is what streams, and the most an exit can ever pay.

## Lifecycle

| State | Enters when | What can happen |
| --- | --- | --- |
| Pending | Deploy, if `windowStart` is in the future | Nothing |
| Open | `windowStart` | `mint` |
| Closed | The window passes, or a capped early limit sells out | `finalize` |
| Failed | `finalize` with fewer than `minCopies` | `refund` for the full price |
| Streaming | `finalize` with enough copies | `exit`, `remint`, `claim`, `lastCall`, `openPublic`, `mintPublic` |
| Ended | The stream runs out, or the notice after `lastCall` runs out | `claim`, `openPublic`, `mintPublic` |

Anyone can call `finalize`. The stream clock starts at finalize.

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
| `mintPublic` | `publicProceeds += payment`. Never enters `held` |

Remint needs no special case. The new copy has the same exit value as every other early copy, and the rest of what the reminter paid falls into the artist's claimable amount: the advance plus the share that would already have streamed. This is the same math as Founding Patron.

The fee is pulled, never pushed, so a broken fee recipient cannot block finalize or remint. Payouts to holders use a transfer that a reverting receiver cannot block.

## Ending the stream

The stream ends one of two ways. It runs out at `streamStart + streamLength`. Or the artist calls `lastCall`, once, which moves the end to now plus `noticeLength` if that is earlier. Exits stay open on the same curve until the end. After it, everything left in escrow is the artist's.

`lastCall` can shorten the stream and never extend it. A notice of zero closes exits in the same block.

No art action moves money. Setting or revising the artwork, opening the public sale and freezing are separate calls, and none of them touches the escrow.

## Supply and ids

* Live supply is live early copies plus public copies. It never exceeds `cap`
* Open remint spots are early copies sold in the window minus live early copies, while remint is open. Unsold early capacity never becomes a remint spot
* Remint closes when the public sale opens, when `lastCall` is called, or when the stream ends
* Public capacity is `cap` minus live supply. An exit after the public sale opens frees a public slot
* Ids start at 1 and only go up. A burned id is never used again, so with remints or exits the highest id can exceed `cap`
* Every id below the first public id is an early copy. `isEarly(id)` reads this onchain

## Artwork

The token holds a renderer address and a frozen flag. `tokenURI` and `contractURI` delegate to the renderer. With no renderer set, the token returns a minimal onchain name.

A renderer is deployed for one token, stores that token's address itself, and takes only the id. The artist can point to a new renderer at any time until `freeze`, which locks the pointer for good. The art is only permanent if the renderer it points to has no setters left. The stock renderer has its own `lock` for that.

The stock renderer shows a project card until the artist sets an artwork, then that artwork on every live copy. Name, id and early status are assembled onchain, so copies are numbered without per token files.

## Notes

`note(text, mediaURI)` emits the text in an event and updates `noteCount` and `lastNoteAt` in storage. The event keeps the words without any server. The two stored values let a renderer or another contract see when the artist last posted. Posting is never required and has no effect on money.

## What the contract does not do

* It cannot force delivery. A collector's protection is the exit, and it shrinks with time
* It gives no notice guarantee. `noticeLength` is the artist's choice and can be zero. It is visible before anyone mints
* The wallet limit is per address and does not stop someone using many addresses
* An artist can buy their own early copies to reach the minimum. It costs them the fee
* There is no pause and no rescue function. ETH forced into the contract outside its functions stays there

## Deploy

```bash
cd contracts
PREMINT_NAME="Future Work" PREMINT_SYMBOL=FUTURE \
PREMINT_ARTIST=0xYourArtistAddress \
PREMINT_EARLY_PRICE=50000000000000000 PREMINT_MIN_PUBLIC_PRICE=100000000000000000 \
PREMINT_MIN_COPIES=10 PREMINT_EARLY_LIMIT=20 PREMINT_CAP=30 \
PREMINT_WINDOW_LENGTH=604800 PREMINT_STREAM_LENGTH=31536000 PREMINT_NOTICE_LENGTH=1209600 \
PREMINT_ADVANCE_BPS=4000 PREMINT_ROYALTY_BPS=500 \
forge script script/DeployPremint.s.sol --rpc-url "$RPC_URL" --account "$ACCOUNT" --broadcast
```

The script deploys the token and the stock renderer. If the broadcaster is the artist it also wires the renderer. Optional values and their defaults are listed at the top of the script.

## Test

```bash
cd contracts
forge test --match-path 'test/premint/**'
FOUNDRY_PROFILE=invariant forge test --match-path 'test/premint/invariants/*'
bash script/test/e2e-premint-anvil.sh
python3 -I script/test/mutate-premint.py .
```
