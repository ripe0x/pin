import { pageMetadata } from "@/lib/page-metadata"
import Link from "next/link"
import { formatEther } from "viem"
import { Icon } from "@/components/artist-page/PageChrome"
import { Artwork } from "@/components/media/Artwork"
import { resolveDisplayNames } from "@/lib/artist-queries"
import { artistCredits } from "@/lib/artist-credits"
import { display } from "@/lib/display-store"
import type { GalleryArtist } from "@/lib/discovery"
import { chooseDisplayMedia, type DisplayMedia } from "@/lib/display-media"
import { getMediaDeliveries } from "@/lib/media-delivery"
import { getRecentSettledAuctions } from "@/lib/indexer-queries"
import { getOpenAuctions } from "@/lib/landing-auctions"
import s from "@/components/discovery/pages.module.css"

const TITLE = "Auctions"
const DESCRIPTION =
  "Open and recently settled auctions across PND’s artist-owned houses."

export const metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: "/auctions",
})

// Listings read live production data; keep the shell dynamic so a stale
// build artifact never freezes them.
export const dynamic = "force-dynamic"

type Lot = {
  key: string
  href: string
  title: string
  media: DisplayMedia
  artist?: GalleryArtist
  seller: string
  when: string
  priceWei: string
  status: string
}

const PER_PAGE = 48

type Search = Promise<{ view?: string; sort?: string; page?: string }>

export default async function AuctionsPage({ searchParams }: { searchParams: Search }) {
  const { view, sort, page: rawPage } = await searchParams
  const settled = view === "settled"
  const byPrice = !settled && sort === "price"
  const found = await (settled ? settledLots() : openLots())
  const all = found && found.lots
  // Older copies still show the art, without terms that may have changed.
  const outdated = !!found && !found.live
  if (all && byPrice && !outdated) all.sort((a, b) => Number(BigInt(a.priceWei) - BigInt(b.priceWei)))
  const last = Math.max(1, Math.ceil((all?.length ?? 0) / PER_PAGE))
  const page = Math.min(last, Math.max(1, Math.floor(Number(rawPage)) || 1))
  const lots = all && all.slice((page - 1) * PER_PAGE, page * PER_PAGE)
  const pageHref = (to: number) => {
    const query = new URLSearchParams({
      ...(settled && { view: "settled" }), ...(byPrice && { sort: "price" }), ...(to > 1 && { page: String(to) }),
    }).toString()
    return query ? `/auctions?${query}` : "/auctions"
  }

  return (
    <div className={s.page}>
      <header className={s.head}>
        <h1>Auctions</h1>
        <nav className={s.options} aria-label="Auctions">
          <div>
            <Link prefetch={false} href="/auctions" aria-current={settled ? undefined : "page"}>Open</Link>
            <Link prefetch={false} href="/auctions?view=settled" aria-current={settled ? "page" : undefined}>Recently settled</Link>
          </div>
          {!settled && !outdated && all && all.length > 1 && (
            <Link prefetch={false} className={s.sort} href={byPrice ? "/auctions" : "/auctions?sort=price"}>
              {byPrice ? "Ending soonest" : "Sort by price"}
            </Link>
          )}
        </nav>
      </header>

      {outdated && (
        <p className={s.empty} role="status">Live availability is temporarily unavailable. Try again shortly.</p>
      )}
      {lots === null ? (
        <p className={s.empty}>Live availability is temporarily unavailable. Try again shortly.</p>
      ) : lots.length === 0 ? (
        <p className={s.empty}>{settled ? "No settled auctions yet." : "No auctions are open right now."}</p>
      ) : (
        <div className={s.records}>
          <div className={s.recordHead} aria-hidden="true">
            <span>Work</span>
            <span>Artist or seller</span>
            <span>{settled ? "Settled" : "Ends"}</span>
            <span>{settled ? "Winning bid" : "Price"}</span>
          </div>
          {lots.map((lot) => (
            <div className={s.record} key={lot.key}>
              <Link href={lot.href} prefetch={false} className={s.title}>
                <span className={s.thumb}>
                  <Artwork media={lot.media} alt="" className="h-full w-full object-contain" />
                </span>
                <span>{lot.title}</span>
              </Link>
              {lot.artist ? (
                <Link href={lot.artist.href} prefetch={false} className={s.credit}>
                  <bdi>{lot.artist.name}</bdi> <Icon name="arrow" />
                </Link>
              ) : (
                <span className={s.credit}>Listed by {lot.seller}</span>
              )}
              <span className={s.lot}>{outdated ? "" : lot.when}</span>
              <Link href={lot.href} prefetch={false} className={s.price} aria-label={`Open ${lot.title}`}>
                {!outdated && (
                  <span>
                    {formatEth(lot.priceWei)}
                    <small>{lot.status}</small>
                  </span>
                )}
                <span className={s.round}><Icon name="arrow" /></span>
              </Link>
            </div>
          ))}
        </div>
      )}
      {last > 1 && (
        <nav className={s.pager} aria-label="Pages">
          {page > 1 && <Link href={pageHref(page - 1)} prefetch={false} rel="prev"><Icon name="arrow" angle={180} /> Previous</Link>}
          <span aria-current="page">Page {page} of {last}</span>
          {page < last && <Link href={pageHref(page + 1)} prefetch={false} rel="next">Next <Icon name="arrow" /></Link>}
        </nav>
      )}

      <details className={s.guide}>
        <summary className="mb-4 cursor-pointer text-lg">How artist-owned auctions work</summary>
        {/* A fragment inside the disclosure opens it for existing guide links. */}
        <p id="auction-guide" className="scroll-mt-24">
          Each artist controls their own auction house on Ethereum. Bids on PND and on
          the artist’s <a href="/sites">own site</a> go to the same contract.
        </p>
        <h3>Listing a work</h3>
        <p>
          The auction house holds the work while it’s listed. You can change the reserve
          or cancel until the first bid. V2 houses also support ERC-1155 editions.
        </p>
        <h3>Bidding</h3>
        <p>
          Bid in ETH. The first bid that meets the reserve starts the clock.
          Each new bid must raise the current bid by at least 5%.
          A bid with less than 15 minutes left resets the timer to 15 minutes.
        </p>
        <p>
          If someone outbids you, the contract refunds your bid. If your wallet
          rejects the refund, you can withdraw it from the auction house.
        </p>
        <h3>Settlement</h3>
        <p>
          After time runs out, anyone can settle the auction. The winner receives the work.
          The proceeds go to the seller’s payout address, less any contract fee.
          On V2, if delivery fails, payment waits until someone retries settlement successfully.
        </p>
      </details>
    </div>
  )
}

type Found = { lots: Lot[]; live: boolean } | null

async function openLots(): Promise<Found> {
  const open = await getOpenAuctions().catch(() => null)
  if (!open) return null
  const now = Math.floor(Date.now() / 1000)
  return { live: open.live, lots: open.cards.map((c) => ({
    key: `${c.house}:${c.auctionId}`,
    href: `/${c.tokenContract}/${c.tokenId}`,
    title: c.title ?? `Token #${c.tokenId}`,
    media: c.artwork,
    artist: c.artist ?? undefined,
    seller: c.sellerLabel,
    // Reserve auctions start their clock with the first bid.
    when: !c.hasBid ? "Starts at first bid" : c.endTime > now ? `Ends in ${endsIn(c.endTime - now)}` : "Ended",
    priceWei: c.priceWei,
    status: !c.hasBid ? "Reserve" : c.endTime > now ? "Current bid" : "Awaiting settlement",
  })) }
}

// A settled sale does not change, so an older list is still right.
async function settledLots(): Promise<Found> {
  const lots = await display("settled-auctions", readSettledLots, {
    freshMs: 60_000, staleMs: 24 * 60 * 60_000, waitMs: 2_500,
  }).catch(() => null)
  return lots && { lots: lots.value, live: true }
}

async function readSettledLots(): Promise<Lot[]> {
  const rows = await getRecentSettledAuctions()
  if (!rows) throw new Error("auction index unavailable")
  const refs = rows.map((r) => ({ contract: r.tokenContract, tokenId: r.tokenId }))
  const [deliveries, credits, names] = await Promise.all([
    getMediaDeliveries(refs),
    artistCredits(refs),
    resolveDisplayNames(rows.map((r) => r.seller)),
  ])
  return rows.map((r) => {
    const key = `${r.tokenContract}:${r.tokenId}`
    return {
      key: `${r.house}:${r.auctionId}`,
      href: `/auction/${r.house}/${r.auctionId}`,
      title: r.title ?? `Token #${r.tokenId}`,
      media: chooseDisplayMedia(r, deliveries.get(key), { contract: r.tokenContract, tokenId: r.tokenId }),
      artist: credits.get(key),
      seller: names.get(r.seller.toLowerCase()) ?? r.seller,
      when: new Date(r.settledAt * 1000).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
      priceWei: r.amountWei,
      status: "Sold",
    }
  })
}

function formatEth(wei: string): string {
  const value = Number(formatEther(BigInt(wei)))
  return `${value.toLocaleString("en-US", { maximumFractionDigits: value >= 1 ? 3 : 4 })} ETH`
}

function endsIn(seconds: number): string {
  if (seconds < 3600) return `${Math.max(1, Math.ceil(seconds / 60))}m`
  if (seconds < 86_400) return `${Math.ceil(seconds / 3600)}h`
  return `${Math.ceil(seconds / 86_400)}d`
}
