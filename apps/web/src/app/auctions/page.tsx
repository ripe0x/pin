import { pageMetadata } from "@/lib/page-metadata"
import Link from "next/link"
import { formatEther } from "viem"
import { Icon } from "@/components/artist-page/PageChrome"
import { Artwork } from "@/components/media/Artwork"
import { resolveDisplayNames } from "@/lib/artist-queries"
import { artistCredits } from "@/lib/discovery-data"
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
  const all = await (settled ? settledLots() : openLots())
  if (all && byPrice) all.sort((a, b) => Number(BigInt(a.priceWei) - BigInt(b.priceWei)))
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
          {!settled && all && all.length > 1 && (
            <Link prefetch={false} className={s.sort} href={byPrice ? "/auctions" : "/auctions?sort=price"}>
              {byPrice ? "Ending soonest" : "Sort by price"}
            </Link>
          )}
        </nav>
      </header>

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
              <span className={s.lot}>{lot.when}</span>
              <Link href={lot.href} prefetch={false} className={s.price} aria-label={`Open ${lot.title}`}>
                <span>
                  {formatEth(lot.priceWei)}
                  <small>{lot.status}</small>
                </span>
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
          PND lets an artist deploy and run their own onchain auction contract.
        </p>
      
              <h3>
          What the contract does
        </h3>
        <p>
          An auction house contract holds NFTs you list, accepts ETH
          bids, enforces the reserve price and the 5% minimum bid
          increment, extends the auction by 15 minutes when a bid lands
          in the final 15 minutes (anti-snipe), and settles by sending
          the NFT to the winning bidder and the ETH to you, minus any
          protocol fee that was set when the contract was deployed.
        </p>
        <p>
          One contract per owner. One auction per token at a time.
          ETH-only. ERC-721 today, plus ERC-1155 on the newer V2 contract.
        </p>
      
              <h3>
          Who deploys it
        </h3>
        <p>
          You do. A factory contract handles the deployment. You sign one
          transaction and you get back an auction house contract that is
          yours. The transaction is cheap because the factory uses a
          minimal-proxy clone, so the per-deploy cost is closer to a
          token transfer than to deploying a full contract.
        </p>
        <p>
          The factory only lets one auction house exist per wallet. If
          you already have one, the factory will point you to it instead
          of deploying a second.
        </p>
      
              <h3>
          Who owns it
        </h3>
        <p>
          The wallet that called the factory. That is locked at deploy
          time. The owner cannot be transferred and cannot be renounced.
          PND has no admin role, no upgrade path, no pause switch, and
          no ability to change any of the contract&rsquo;s parameters
          after deployment.
        </p>
        <p>
          If you want different terms, you deploy a new contract under a
          different wallet from a different factory.
        </p>
      
              <h3>
          How listing works
        </h3>
        <p>
          You call <code>createAuction</code>{" "}
          on your house with the NFT&rsquo;s contract address, its token
          ID, a duration, and a reserve price. The contract takes
          custody of the NFT in the same transaction.
        </p>
        <p>
          The clock does not start when you list. It starts on the first
          bid that meets the reserve. Before that first bid, you can
          edit the reserve price, cancel the auction, or just leave it
          sitting.
        </p>
      
              <h3>
          How bidding works
        </h3>
        <p>
          Anyone can bid. The first bid must meet or beat the reserve.
          Every later bid must beat the current high bid by at least 5%.
          When a new bid lands, the previous bidder is automatically
          refunded their ETH in the same transaction.
        </p>
        <p>
          If a bid arrives in the last 15 minutes, the auction extends
          by another 15 minutes. This keeps sniping at the last second
          from being a winning strategy.
        </p>
        <p>
          If a refund to a previous bidder ever fails (some smart-contract
          wallets reject the direct send), the refund is held inside the
          contract and that bidder can withdraw it at any time.
        </p>
      
              <h3>
          How settlement works
        </h3>
        <p>
          After the timer runs out, anyone can call{" "}
          <code>endAuction</code>. That
          single transaction transfers the NFT to the winning bidder and
          sends the ETH to you, minus the protocol fee if one was set
          when your house was deployed. The factory PND deploys from
          today sets that fee to zero.
        </p>
        <p>
          You do not have to be the one to settle. A collector,
          observer, or PND&rsquo;s frontend can call it on your behalf.
          Once settled, the slot is cleared and you can list the same
          token again later if you want.
        </p>
        <p>
          The V2 contract settles a little differently: it only pays you
          once the NFT has actually reached the winner. If that delivery
          fails, for example a paused collection or a wallet that
          rejects the token, nobody is paid yet and the sale can be
          retried until it goes through, so a bad delivery can never
          take your NFT without paying you.
        </p>
      
              <h3>
          What PND&rsquo;s frontend does
        </h3>
        <p>
          Artists can deploy an auction house, list work and settle auctions.
          Collectors can bid on PND or on an artist’s own site. Both sites
          use the same auction contract.
        </p>
        <p>
          The frontend reads the contracts. It is not in the path of any
          transaction. Bids are signed by the bidder and sent to the
          contract directly. ETH and NFTs never pass through PND.
        </p>
      
              <h3>
          What happens if PND&rsquo;s frontend disappears
        </h3>
        <p>
          The auction contracts keep working.
        </p>
        <p>
          You can list, cancel, settle, recover stuck tokens, and edit
          reserves directly against the contract from a block explorer
          or any wallet&rsquo;s contract-interaction view. Bidders can
          place bids, withdraw failed refunds, and trigger settlement
          the same way. The contracts have no dependency on PND being
          online.
        </p>
        <p>
          Anyone can also build a new frontend on top of the same
          contracts. The factory and the houses are public and
          permissionless to read. Other interfaces can coexist with
          PND&rsquo;s, replace it, or specialize in a slice of it.
        </p>
      
              <h3>
          Why this is useful
        </h3>
        <p>
          You own the selling layer for your own work. The contract
          cannot be reassigned away from you, the fee is whatever was
          set at deploy and cannot be raised on you, and listings cannot
          be silently removed by a third party. If a platform you
          previously sold through closes, takes a listing down, or
          changes terms, none of that affects auctions that live in
          your own contract.
        </p>
        <p>
          Provenance reads cleanly too. The collector record points at
          your contract, not at a marketplace router.
        </p>
      
              <h3>
          Tradeoffs vs a shared platform contract
        </h3>
        <p>
          A shared marketplace already has an audience, a search index,
          a feed, and a brand collectors recognize. An artist-owned
          contract has whoever the artist brings. Distribution is the
          honest tradeoff.
        </p>
        <p>
          You also take on a little operational responsibility. You
          (or your collector, or PND&rsquo;s frontend) call settle,
          you decide reserves, you decide when to list. The contract
          will not chase a buyer for you.
        </p>
        <p>
          Liquidity does not pool. Your house is not part of a global
          order book. For some artists that is a feature; for others
          it is a real cost.
        </p>
        <p>
          A platform can still add taste, curation, context, and a
          collector relationship around your contract. Those things
          do not require owning the contract itself. Artist-owned
          contracts are about removing the dependency on any single
          platform existing forever, not about replacing what platforms
          actually do well.
        </p>
      
              <h3>
          Getting started
        </h3>
        <p>
          Deploy your house at{" "}
          <a href="/auction/new">
            /auction/new
          </a>
          . If you want a dedicated site for your auctions, see{" "}
          <a href="/sites">
            /sites
          </a>
          .
        </p>
      </details>
    </div>
  )
}

async function openLots(): Promise<Lot[] | null> {
  const cards = await getOpenAuctions().catch(() => null)
  if (!cards) return null
  const now = Math.floor(Date.now() / 1000)
  const credits = await artistCredits(cards.map((c) => ({ contract: c.tokenContract, tokenId: c.tokenId })))
  return cards.map((c) => ({
    key: `${c.house}:${c.auctionId}`,
    href: `/${c.tokenContract}/${c.tokenId}`,
    title: c.title ?? `Token #${c.tokenId}`,
    media: c.artwork,
    artist: credits.get(`${c.tokenContract.toLowerCase()}:${c.tokenId}`),
    seller: c.sellerLabel,
    // Reserve auctions start their clock with the first bid.
    when: !c.hasBid ? "Starts at first bid" : c.endTime > now ? `Ends in ${endsIn(c.endTime - now)}` : "Ended",
    priceWei: c.priceWei,
    status: !c.hasBid ? "Reserve" : c.endTime > now ? "Current bid" : "Awaiting settlement",
  }))
}

async function settledLots(): Promise<Lot[] | null> {
  const rows = await getRecentSettledAuctions().catch(() => null)
  if (!rows) return null
  const refs = rows.map((r) => ({ contract: r.tokenContract, tokenId: r.tokenId }))
  const [deliveries, credits, names] = await Promise.all([
    getMediaDeliveries(refs),
    artistCredits(refs),
    resolveDisplayNames(rows.map((r) => r.seller)).catch(() => new Map<string, string>()),
  ])
  return rows.map((r) => {
    const key = `${r.tokenContract}:${r.tokenId}`
    return {
      key: `${r.house}:${r.auctionId}`,
      href: `/auction/${r.house}/${r.auctionId}`,
      title: r.title ?? `Token #${r.tokenId}`,
      media: chooseDisplayMedia(r, deliveries.get(key), { contract: r.tokenContract, tokenId: r.tokenId }),
      artist: credits.get(key),
      seller: names.get(r.seller) ?? `${r.seller.slice(0, 6)}…${r.seller.slice(-4)}`,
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
