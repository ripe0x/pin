import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { cache } from "react"
import Link from "next/link"
import { ipfsToHttp } from "@pin/shared"
import { Icon } from "@/components/artist-page/PageChrome"
import { PlayButton, WorkArt } from "@/components/discovery/PieceView"
import s from "@/components/discovery/pages.module.css"
import { AuctionPanel } from "@/components/auction/AuctionPanel"
import { DeferredLotCard } from "@/components/auction/DeferredLotCard"
import { PendingRefundCard } from "@/components/auction/PendingRefundCard"
import { SettledAuctionSummary } from "@/components/auction/SettledAuctionSummary"
import { TokenMedia } from "@/components/token/TokenMedia"
import { getAuctionDetail } from "@/lib/auctions"
import { resolveTokenMetadataDirect } from "@/lib/onchain-discovery"
import { formatEthAmount } from "@/lib/format-eth"
import { workMedia } from "@/lib/work-media"
import { isCrawler } from "@/lib/crawler"

export const revalidate = 60

type Params = Promise<{ house: string; auctionId: string }>

// Request-scoped memo: `generateMetadata` and the page body both call this, so
// one request resolves the auction + metadata once. `cache()` is React's
// built-in per-request dedup, no cross-request leakage.
const getAuctionPageData = cache(async (house: string, auctionId: string) => {
  const detail = await getAuctionDetail(house, auctionId).catch(() => null)
  if (!detail) return null
  const meta = await resolveTokenMetadataDirect(
    detail.nftContract,
    detail.tokenId,
  ).catch(() => null)
  return { detail, meta }
})

function shortDescription(
  detail: NonNullable<Awaited<ReturnType<typeof getAuctionPageData>>>["detail"],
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
  const data = await getAuctionPageData(house, auctionId)
  if (!data) return { title: "Auction not found" }

  const tokenName = data.meta?.name ?? `#${data.detail.tokenId}`
  const ogTitle = `${tokenName} · ${shortDescription(data.detail)}`
  const description = shortDescription(data.detail)
  const image = data.meta?.image ? ipfsToHttp(data.meta.image) : undefined
  return {
    // Bare token name; the root layout's `%s | PND` template adds the suffix.
    title: tokenName,
    description,
    openGraph: {
      title: ogTitle,
      description,
      images: image ? [image] : undefined,
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description,
      images: image ? [image] : undefined,
    },
  }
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

  const data = await getAuctionPageData(house, auctionId)
  if (!data) notFound()

  const { detail, meta } = data
  const { imageUrl, animationUrl, programUrl } = workMedia(detail.nftContract, detail.tokenId, meta)
  const title = meta?.name ?? `#${detail.tokenId}`
  const tokenHref = `/${detail.nftContract}/${detail.tokenId}`
  const platformLabel =
    detail.source === "foundation"
      ? "Foundation"
      : `${detail.sellerDisplay}’s auction house`

  return (
    <section className={s.split}>
      <div className={s.showpiece}>
        <div className={s.display}>
          {programUrl ? (
            <WorkArt
              work={{ id: `${detail.nftContract}:${detail.tokenId}`, title, img: imageUrl, text: "", url: tokenHref, visible: true, programUrl }}
            />
          ) : (
            <TokenMedia imageUrl={imageUrl} animationUrl={animationUrl} title={title} />
          )}
        </div>
      </div>

      <div className={s.copy}>
        <Link href="/auctions" className={s.back}><Icon name="arrow" angle={180} /> Auctions</Link>
        <h1>{title}</h1>
        <Link href={`/artist/${detail.seller}`} className={s.credit}>
          Auctioned by <bdi>{detail.sellerDisplay}</bdi> <Icon name="arrow" />
        </Link>
        {programUrl && (
          <div className={s.playing}>
            <span>Onchain program</span>
            <PlayButton />
          </div>
        )}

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

        <div className={s.rows}>
          <Link href={tokenHref} className={s.row}>
            <span>Work and provenance</span>
            <span>Token #{detail.tokenId} <Icon name="arrow" /></span>
          </Link>
          <a href={`https://evm.now/address/${detail.marketAddress}`} target="_blank" rel="noopener noreferrer" className={s.row}>
            <span>{platformLabel}</span>
            <span>Auction #{detail.auctionId} <Icon name="open" /></span>
          </a>
        </div>
      </div>
    </section>
  )
}
