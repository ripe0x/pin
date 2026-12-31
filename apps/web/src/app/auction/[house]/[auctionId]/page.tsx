import type { Metadata } from "next"
import { pageMetadata, shareImage } from "@/lib/page-metadata"
import { notFound } from "next/navigation"
import { cache, Suspense } from "react"
import Link from "next/link"
import { MAINNET_CHAIN_ID, NFT_MARKET } from "@pin/addresses"
import { Icon } from "@/components/artist-page/PageChrome"
import { PlayButton, WorkArt } from "@/components/discovery/PieceView"
import s from "@/components/discovery/pages.module.css"
import { AuctionPanel } from "@/components/auction/AuctionPanel"
import { DeferredLotCard } from "@/components/auction/DeferredLotCard"
import { PendingRefundCard } from "@/components/auction/PendingRefundCard"
import { SettledAuctionSummary } from "@/components/auction/SettledAuctionSummary"
import { TokenMedia } from "@/components/token/TokenMedia"
import { getAuctionDetail, readAuctionLot, type AuctionDetail } from "@/lib/auctions"
import { shortAddress } from "@/lib/collection"
import { within } from "@/lib/db"
import { display } from "@/lib/display-store"
import { formatEthAmount } from "@/lib/format-eth"
import { PLACEHOLDER } from "@/lib/work-media"
import { getWork } from "@/lib/work-record"
import { isCrawler } from "@/lib/crawler"

export const revalidate = 60

type Params = Promise<{ house: string; auctionId: string }>

const WAIT_MS = 4_000
const FND_MARKET = NFT_MARKET[MAINNET_CHAIN_ID].toLowerCase()

/**
 * The lot and its artwork do not change, so they come from stored copies and
 * survive an outage. The auction itself is always read live, in its own
 * section, and offers no action when it cannot be read.
 */
const getLot = cache(async (house: string, auctionId: string) => {
  const { value: lot } = await display(
    `auction-lot:${house.toLowerCase()}:${auctionId}`,
    () => readAuctionLot(house, auctionId),
    { freshMs: 24 * 60 * 60_000, staleMs: 7 * 24 * 60 * 60_000, waitMs: 2_000, keep: (found) => found !== null },
  )
  // A burned work still has an auction record.
  return lot && { ...lot, work: await getWork(lot.contract, lot.tokenId) }
})

const getDetail = cache((house: string, auctionId: string) =>
  within(getAuctionDetail(house, auctionId), WAIT_MS))

function shortDescription(
  detail: AuctionDetail,
): string {
  if (detail.status === "settled" && detail.finalPriceWei != null) {
    return `Sold for ${formatEthAmount(detail.finalPriceWei)} ETH`
  }
  if (detail.status === "deferred") {
    return "Auction ended, delivery pending. Nobody has been paid yet."
  }
  if (detail.status === "unwound" || detail.status === "unwound_return_pending") {
    return "Auction unwound, winning bid refunded."
  }
  if (detail.status === "active" && detail.live) {
    return detail.live.awaitingFirstBid
      ? `Reserve ${formatEthAmount(detail.live.amount)} ETH. Bid live.`
      : `Currently ${formatEthAmount(detail.live.amount)} ETH. Bid live.`
  }
  return "Auction cancelled."
}

export async function generateMetadata({
  params,
}: {
  params: Params
}): Promise<Metadata> {
  const { house, auctionId } = await params
  const lot = await getLot(house, auctionId)
  if (!lot) return { title: "Auction not found" }

  const title = lot.work?.title ?? `#${lot.tokenId}`
  // Without the auction's state, say nothing about it.
  const detail = await getDetail(house, auctionId).catch(() => null)
  const description = detail ? shortDescription(detail) : title
  return pageMetadata({
    // Bare token name; the root layout's `%s | PND` template adds the suffix.
    title,
    shareTitle: detail ? `${title} · ${description}` : title,
    description,
    path: `/auction/${house}/${auctionId}`,
    image: shareImage(lot.work?.media?.imageUrl),
  })
}

export default async function AuctionPage({ params }: { params: Params }) {
  const { house, auctionId } = await params

  // Crawlers only need OG metadata (already produced by generateMetadata).
  // Short-circuit so unfurl bursts don't fan out to the bid-history / ENS
  // reads the body performs.
  if (await isCrawler()) {
    return (
      <p className={s.copy}>Loading auction…</p>
    )
  }

  const lot = await getLot(house, auctionId)
  if (!lot) notFound()

  const { contract, tokenId, work } = lot
  const { imageUrl, animationUrl, programUrl } =
    work?.media ?? { imageUrl: PLACEHOLDER, animationUrl: null, programUrl: null }
  const title = work?.title ?? `#${tokenId}`
  const tokenHref = `/${contract}/${tokenId}`

  return (
    <section className={s.split}>
      <div className={s.showpiece}>
        <div className={s.display}>
          {programUrl ? (
            <WorkArt
              work={{ id: `${contract}:${tokenId}`, title, img: imageUrl, text: "", url: tokenHref, visible: true, programUrl }}
            />
          ) : (
            <TokenMedia imageUrl={imageUrl} animationUrl={animationUrl} previewUrl={work?.previewUrl} title={title} />
          )}
        </div>
      </div>

      <div className={s.copy}>
        <Link href="/auctions" className={s.back}><Icon name="arrow" angle={180} /> Auctions</Link>
        <h1>{title}</h1>
        <Link href={`/artist/${lot.seller}`} className={s.credit}>
          Auctioned by{" "}
          <Suspense fallback={<bdi>{shortAddress(lot.seller)}</bdi>}>
            <SellerName house={house} auctionId={auctionId} seller={lot.seller} />
          </Suspense>{" "}
          <Icon name="arrow" />
        </Link>
        {programUrl && (
          <div className={s.playing}>
            <span>Onchain program</span>
            <PlayButton />
          </div>
        )}

        <Suspense fallback={null}><AuctionState house={house} auctionId={auctionId} /></Suspense>

        <div className={s.rows}>
          <Link href={tokenHref} className={s.row}>
            <span>Work and provenance</span>
            <span>Token #{tokenId} <Icon name="arrow" /></span>
          </Link>
          <a href={`https://evm.now/address/${house}`} target="_blank" rel="noopener noreferrer" className={s.row}>
            <span>
              {house.toLowerCase() === FND_MARKET ? "Foundation" : (
                <>
                  <Suspense fallback={shortAddress(lot.seller)}>
                    <SellerName house={house} auctionId={auctionId} seller={lot.seller} />
                  </Suspense>’s auction house
                </>
              )}
            </span>
            <span>Auction #{auctionId} <Icon name="open" /></span>
          </a>
        </div>
      </div>
    </section>
  )
}

type Ref = { house: string; auctionId: string }

async function SellerName({ house, auctionId, seller }: Ref & { seller: string }) {
  const detail = await getDetail(house, auctionId).catch(() => null)
  return <bdi>{detail?.sellerDisplay ?? shortAddress(seller)}</bdi>
}

async function AuctionState({ house, auctionId }: Ref) {
  const detail = await getDetail(house, auctionId).catch(() => null)
  // An open auction whose terms are missing is unknown, not cancelled.
  if (!detail || (detail.status === "active" && !detail.live)) {
    return (
      <div className={s.market}>
        <p className={s.row}>
          <span>Auction status didn’t load.</span>
          <a href={`/auction/${house}/${auctionId}`}>Try again</a>
        </p>
      </div>
    )
  }
  return (
    <div className={s.market}>
      {detail.status === "active" && detail.live ? (
        <AuctionPanel auction={detail.live} />
      ) : detail.status === "settled" ? (
        <SettledAuctionSummary
          auction={{
            seller: detail.seller,
            sellerDisplay: detail.sellerDisplay,
            winner: detail.winner ?? "",
            winnerDisplay: detail.winnerDisplay,
            amount: detail.finalPriceWei ?? 0n,
            settledAtTime: detail.settledAtTime ?? 0,
            bids: detail.bids,
            tokenStandard: detail.tokenStandard,
            quantity: detail.quantity,
          }}
        />
      ) : detail.status === "deferred" ||
        detail.status === "unwound" ||
        detail.status === "unwound_return_pending" ? (
        <DeferredLotCard
          houseAddress={detail.marketAddress}
          auctionId={detail.auctionId}
          status={detail.status}
          winner={detail.winner}
          winnerDisplay={detail.winnerDisplay || "the winner"}
          sellerDisplay={detail.sellerDisplay}
          deferredAtTime={detail.deferredAtTime}
          refundAmount={detail.refundAmount}
        />
      ) : (
        <p className={s.row}><span>Auction cancelled</span><span>No sale</span></p>
      )}
      {/* A refund owed to the connected wallet on this house. Renders
          nothing when disconnected or the balance is zero. */}
      {detail.source === "sovereign" && (
        <PendingRefundCard houseAddress={detail.marketAddress} houseVersion={detail.houseVersion} />
      )}
    </div>
  )
}
