import "server-only"
import { artistCredits } from "./artist-credits"
import type { GalleryArtist } from "./discovery"
import { display, expireDisplay, type Shown } from "./display-store"
import { chooseDisplayMedia, type DisplayMedia } from "./display-media"
import { getMediaDeliveries } from "./media-delivery"
import { readEnsIdentities } from "./ens-identity-store"
import { getActivePndAuctions } from "./indexer-queries"

/**
 * View model for the landing auction shelf. JSON-safe so the shelf caches
 * as one entry with batched metadata, delivery and ENS reads.
 */
export type AuctionShelfCard = {
  house: string
  auctionId: string
  /** NFT contract address; the token page lives at `/<tokenContract>/<tokenId>`. */
  tokenContract: string
  tokenId: string
  title: string | null
  /** Metadata image URL (raw, may be ipfs://); the hero's static fallback. */
  imageUrl: string | null
  /** Metadata animation_url (raw, may be ipfs://); the hero plays it when set. */
  animationUrl: string | null
  /** Token metadata description; shown under the byline on the hero. */
  description: string | null
  /** Seller address, for the byline avatar fallback (zorb). */
  seller: string
  /** ENS name when resolved, else a truncated address. */
  sellerLabel: string
  /** ENS avatar URL when set, else null (byline falls back to a zorb). */
  sellerAvatarUrl: string | null
  hasBid: boolean
  /** Wei as a decimal string: the current bid when there is one, else the reserve. */
  priceWei: string
  /** Unix seconds; 0 until the first bid starts the clock. */
  endTime: number
  /** Edition count for ERC1155 lots, "1" otherwise. */
  quantity: string
  artwork: DisplayMedia
  /** Who made the work, when an index records it. Never the seller by default. */
  artist: GalleryArtist | null
}

type ActiveAuction = NonNullable<
  Awaited<ReturnType<typeof getActivePndAuctions>>
>[number]

const MAX_ITEMS = 6
// Pull a wider pool than we render so one seller with many open lots does
// not fill the shelf; we round-robin by seller down to MAX_ITEMS below.
const CANDIDATE_POOL = 36
// Upper bound for the full open-auctions listing. PND has far fewer than
// this open at once; add cursor paging here if that ever stops holding.
// ponytail: single-page cap, add paging when open count approaches it.
const ALL_OPEN_LIMIT = 200

/**
 * Enrich raw active auctions into JSON-safe cards. Artwork, title and artist
 * are read together: if the credits cannot be read this throws, and the shelf
 * keeps its previous copy instead of storing one without artists.
 */
async function toShelfCards(live: ActiveAuction[]): Promise<AuctionShelfCard[]> {
  const refs = live.map((a) => ({ contract: a.tokenContract, tokenId: a.tokenId }))
  const [deliveries, identities, credits] = await Promise.all([
    getMediaDeliveries(refs),
    readEnsIdentities(live.map((a) => a.seller)),
    artistCredits(refs),
  ])
  return live.map((a) => {
    const key = `${a.tokenContract.toLowerCase()}:${a.tokenId}`
    const hasBid = a.firstBidTime > 0
    const identity = identities.get(a.seller.toLowerCase())
    return {
      house: a.house,
      auctionId: a.auctionId,
      tokenContract: a.tokenContract,
      tokenId: a.tokenId,
      title: a.metadata.name,
      imageUrl: a.metadata.imageUrl,
      animationUrl: a.metadata.animationUrl,
      description: a.metadata.description,
      seller: a.seller,
      sellerLabel:
        identity?.ensName ?? `${a.seller.slice(0, 6)}…${a.seller.slice(-4)}`,
      sellerAvatarUrl: identity?.avatarUrl ?? null,
      hasBid,
      priceWei: (hasBid ? a.amount : a.reservePrice).toString(),
      endTime: a.endTime,
      quantity: a.tokenStandard === "erc1155" ? a.quantity.toString() : "1",
      artwork: chooseDisplayMedia(a.metadata, deliveries.get(key), {
        contract: a.tokenContract,
        tokenId: a.tokenId,
      }),
      artist: credits.get(key) ?? null,
    }
  })
}

const isOpen = (a: ActiveAuction, now: number) =>
  a.endTime === 0 || a.endTime > now

async function buildAuctionShelf(): Promise<AuctionShelfCard[]> {
  const auctions = await getActivePndAuctions(CANDIDATE_POOL)
  if (auctions === null) throw new Error("auction index unavailable")
  const now = Math.floor(Date.now() / 1000)
  const open = auctions.filter((a) => isOpen(a, now))
  // A running clock (endTime > 0) means a bid has landed; those lots are all
  // worth showing, so never let the per-seller round-robin drop a bidding lot
  // in favour of a still-unbid one. Keep every bidding lot in soonest-ending
  // order, then distribute only the not-yet-bid lots across sellers.
  const bidding = open.filter((a) => a.endTime > 0)
  const awaitingBid = distributeBySeller(open.filter((a) => a.endTime === 0))
  // One spare beyond MAX_ITEMS: the venue hero claims the top live lot, and
  // AvailableNow drops it, so the spare keeps the shelf at MAX_ITEMS.
  return toShelfCards([...bidding, ...awaitingBid].slice(0, MAX_ITEMS + 1))
}

async function buildOpenAuctions(): Promise<AuctionShelfCard[]> {
  const auctions = await getActivePndAuctions(ALL_OPEN_LIMIT)
  if (auctions === null) throw new Error("auction index unavailable")
  const now = Math.floor(Date.now() / 1000)
  // Keep the query's soonest-ending order; the full listing is a browse
  // surface, not the curated home shelf, so no per-seller round-robin.
  return toShelfCards(auctions.filter((a) => isOpen(a, now)))
}

/**
 * Round-robin auctions across sellers, preserving each seller's own order
 * (they arrive sorted soonest-ending first). One pass takes each seller's
 * next lot in first-appearance order, so the head of the shelf shows as many
 * distinct artists as there are, and a single busy seller only fills later
 * slots once everyone else is exhausted.
 */
function distributeBySeller<T extends { seller: string }>(items: T[]): T[] {
  const bySeller = new Map<string, T[]>()
  for (const item of items) {
    const key = item.seller.toLowerCase()
    const queue = bySeller.get(key)
    if (queue) queue.push(item)
    else bySeller.set(key, [item])
  }
  const queues = [...bySeller.values()]
  const out: T[] = []
  for (let i = 0; out.length < items.length; i++) {
    for (const queue of queues) if (i < queue.length) out.push(queue[i])
  }
  return out
}

// After this, a bid, sale or cancellation has probably been missed.
const LIVE_MS = 5 * 60_000
const policy = { freshMs: 30_000, staleMs: LIVE_MS, waitMs: 2_500 }

export type AuctionList = {
  cards: AuctionShelfCard[]
  /** False when the index could not be reached: show the art, not the terms. */
  live: boolean
}

const stillOpen = ({ value, at }: Shown<AuctionShelfCard[]>): AuctionList => {
  const now = Date.now()
  return {
    cards: value.filter((card) => !card.endTime || card.endTime * 1000 > now),
    live: now - at < LIVE_MS,
  }
}

const SHELF = "auction-shelf"
const OPEN = "open-auctions"

/** The homepage selection. Throws only when no copy has ever been stored. */
export const getAuctionShelf = async () => stillOpen(await display(SHELF, buildAuctionShelf, policy))

/** Every open PND auction, soonest-ending first. */
export const getOpenAuctions = async () => stillOpen(await display(OPEN, buildOpenAuctions, policy))

/** Call when an auction is known to have changed. */
export const expireAuctionLists = () => Promise.all([expireDisplay(SHELF), expireDisplay(OPEN)])
