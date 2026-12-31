import "server-only"
import { formatEther } from "viem"
import { sql } from "@/lib/db"
import { preview, type GalleryWork } from "@/lib/discovery"
import { getAuctionShelf } from "@/lib/landing-auctions"

/** The homepage shelf, or null when there is nothing to show and no way to ask. */
export async function featuredAuctions(): Promise<{ works: GalleryWork[]; live: boolean } | null> {
  if (!sql || process.env.INDEXER_DISABLED === "1") return { works: [], live: true }
  const shelf = await getAuctionShelf().catch(() => null)
  return shelf && {
    live: shelf.live,
    works: shelf.cards.map((card) => ({
      ...preview(card.artwork),
      href: `/${card.tokenContract}/${card.tokenId}`,
      title: card.title || `Token #${card.tokenId}`,
      artist: card.artist ?? undefined,
      // An old price reads as a current one, so leave it out.
      auction: shelf.live
        ? { seller: card.sellerLabel, price: formatEther(BigInt(card.priceWei)), hasBid: card.hasBid }
        : undefined,
    })),
  }
}
