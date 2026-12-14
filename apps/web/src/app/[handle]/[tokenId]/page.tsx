import type { Metadata } from "next"
import { Suspense, cache } from "react"
import { SITE_TITLE, ipfsToHttp } from "@pin/shared"
import { FOUNDATION_NFT, MAINNET_CHAIN_ID } from "@pin/addresses"
import { Provenance, type ProvenanceEntry } from "@/components/Provenance"
import { AuctionPanel } from "@/components/auction/AuctionPanel"
import { MoreFromContractSection } from "@/components/auction/MoreFromContract"
import { StartAuctionCTA } from "@/components/auction/StartAuctionCTA"
import { RefreshMetadataButton } from "@/components/token/RefreshMetadataButton"
import { MintEditionCTA } from "@/components/token/MintEditionCTA"
import { TokenMedia } from "@/components/token/TokenMedia"
import {
  getErc1155TokenStats,
  getTokenOnChainData,
  resolveTokenMetadataDirect,
  tokenExistsOnChain,
} from "@/lib/onchain-discovery"
import { getMintEditionInfo } from "@/lib/reads"
import { getAuctionForToken, type AuctionState } from "@/lib/auctions"
import {
  getSettledAuctionForToken,
  getTokenAuctionSales,
  type TokenAuctionSale,
} from "@/lib/indexer-queries"
import { SettledAuctionSummary } from "@/components/auction/SettledAuctionSummary"
import { getArtistIdentity, resolveDisplayName, resolveDisplayNames } from "@/lib/artist-queries"
import { getMuriToken } from "@/lib/reads"
import { MuriPreservationSection } from "@/components/token/MuriBadge"
import { isCrawler } from "@/lib/crawler"
import { readArtistPage } from "@/lib/artist-page-store"
import { tokenKey } from "@/lib/artist-page"
import { Icon } from "@/components/artist-page/PageChrome"
import { WorkRecord } from "@/components/discovery/WorkRecord"
import { PlayButton, WorkArt } from "@/components/discovery/PieceView"
import s from "@/components/discovery/pages.module.css"
import Link from "next/link"

type Params = Promise<{ handle: string; tokenId: string }>

function truncateAddress(addr: string): string {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`
}

/**
 * Merge completed auction sales into the transfer-based provenance timeline,
 * replacing escrow-leg transfers with rich "Sold" entries.
 *
 * An auction settlement emits raw transfers (seller→house on listing,
 * house→winner on settle) that otherwise show as confusing "transferred to a
 * contract" rows. We drop:
 *   - the house→winner settle leg, matched by settlement tx hash (the
 *     settle/finalize call transfers the NFT in the same tx — verified on
 *     maglev: 30/30 settled PND auctions where transfer data exists), and
 *   - any transfer into/out of a known auction house (listing leg,
 *     cancel-return), matched by address.
 * `activeMarket` (the current live auction's house, if any) is added to the
 * drop-set so an in-progress auction's escrow-in doesn't surface as a bare
 * transfer — the live AuctionPanel + "Held in escrow" block already convey it.
 *
 * Everything else (mint, gifts, direct transfers) is kept. Result is sorted
 * newest-first. ERC721 only — callers skip this for auction-free ERC1155.
 */
function mergeAuctionSalesIntoProvenance(
  transferEntries: ProvenanceEntry[],
  sales: TokenAuctionSale[],
  activeMarket: string | null,
): ProvenanceEntry[] {
  if (sales.length === 0) return transferEntries

  const salesByTx = new Map<string, TokenAuctionSale>()
  const marketSet = new Set<string>()
  for (const s of sales) {
    if (s.settlementTxHash) salesByTx.set(s.settlementTxHash.toLowerCase(), s)
    marketSet.add(s.marketAddress.toLowerCase())
  }
  if (activeMarket) marketSet.add(activeMarket.toLowerCase())

  const kept = transferEntries.filter((t) => {
    if (salesByTx.has(t.txHash.toLowerCase())) return false // settle leg
    const from = t.from.toLowerCase()
    const to = (t.to ?? "").toLowerCase()
    if (marketSet.has(from) || marketSet.has(to)) return false // escrow plumbing
    return true
  })

  const soldEntries: ProvenanceEntry[] = sales.map((s) => ({
    event: "Sold",
    from: s.seller,
    fromHandle: truncateAddress(s.seller),
    to: s.winner,
    toHandle: truncateAddress(s.winner),
    timestamp: s.settledAtTime,
    txHash: s.settlementTxHash ?? "",
    auctionHref: `/auction/${s.marketAddress}/${s.auctionId}`,
    priceWei: s.amountWei,
    salePlatform: s.source,
  }))

  return [...kept, ...soldEntries].sort((a, b) => b.timestamp - a.timestamp)
}

// Wrapped in React's `cache()` so calls within the same request — there
// are two: one in `generateMetadata`, one in the page body — share a
// single result. Without this, the metadata + body each ran the full
// fetch independently, doubling RPC fan-out on every cold token-page
// request. `cache()` is React's built-in request-scoped memoization;
// state doesn't leak across requests.
const getTokenPageData = cache(async (handle: string, tokenId: string) => {
  const isAddress = handle.startsWith("0x") && handle.length === 42
  const contract = isAddress ? handle : FOUNDATION_NFT[MAINNET_CHAIN_ID]

  // Fetch metadata, ERC721 on-chain data, and ERC1155 stats in parallel.
  // ERC1155 returns null on ERC721 contracts (and vice-versa for the ERC721
  // path), so we naturally end up with whichever standard the token uses.
  const [meta, onChainData, erc1155, mintInfo, auctionSales, muri] =
    await Promise.all([
      resolveTokenMetadataDirect(contract, tokenId).catch(() => null),
      getTokenOnChainData(contract, tokenId).catch(() => null),
      getErc1155TokenStats(contract, tokenId).catch(() => null),
      // Postgres lookup (no chain read) — non-null only for a worker-indexed Mint
      // edition, which gates the live mint CTA below.
      getMintEditionInfo(contract, tokenId).catch(() => null),
      // Completed auction sales (PND + FND) for the merged provenance timeline.
      // Postgres-only; [] when none / indexer unavailable.
      getTokenAuctionSales(contract, tokenId).catch(() => [] as TokenAuctionSale[]),
      // Postgres-only preservation overlay (muri_tokens) — no live RPC.
      getMuriToken(contract, tokenId).catch(() => null),
    ])

  // Onchain works carry their media inline. Large inline images and every
  // inline HTML program are served by URL from the token_metadata row that
  // resolveTokenMetadataDirect writes through to, so the page never ships
  // them in its HTML, and a program loads only when the visitor presses Play.
  const ref = `${contract.toLowerCase()}/${tokenId}`
  const inlineImage = meta?.image?.startsWith("data:") ? `/api/media/token/${ref}` : null
  const programUrl = /^data:text\/html[;,]/i.test(meta?.animation_url ?? "")
    ? `/api/artwork-program/${ref}`
    : null
  const imageUrl = meta?.image
    ? inlineImage && meta.image.length > 32_768
      ? inlineImage
      : ipfsToHttp(meta.image)
    : "https://placehold.co/1200x1500/F2F2F2/999999?text=Artwork"
  const animationUrl = meta?.animation_url && !programUrl
    ? ipfsToHttp(meta.animation_url)
    : null

  // Verification links: the canonical metadata source (tokenURI) and the
  // artwork, resolved to an HTTP gateway. `data:` URIs are inline JSON with
  // nothing external to open, so skip the metadata link for those.
  const metadataSourceUrl =
    meta?.rawUri && !meta.rawUri.startsWith("data:")
      ? ipfsToHttp(meta.rawUri)
      : null
  const artworkSourceUrl = programUrl
    ?? (meta?.animation_url ? ipfsToHttp(meta.animation_url) : null)
    ?? inlineImage
    ?? (meta?.image ? ipfsToHttp(meta.image) : null)

  // A token is ERC1155 if the indexer has 1155 stats for it. The old check
  // also required `transfers.length > 0`, but the v2 stats reader always
  // returns `transfers: []`, so it was never true — 1155 tokens fell through
  // to the ERC721 path (no edition grid, spurious start-auction CTA).
  const isErc1155 = !!erc1155
  const creator = (onChainData?.creator || erc1155?.creator) ?? ""
  const owner = onChainData?.owner ?? "" // n/a for ERC1155

  const creatorAvatarUrl = creator
    ? (await getArtistIdentity(creator).catch(() => null))?.avatarUrl ?? null
    : null

  const provenance: ProvenanceEntry[] = isErc1155
    ? erc1155!.transfers.map((t) => ({
        event:
          t.from === "0x0000000000000000000000000000000000000000"
            ? "Minted"
            : "Transferred",
        from: t.from,
        fromHandle: truncateAddress(t.from),
        to: t.to,
        toHandle: truncateAddress(t.to),
        timestamp: t.timestamp,
        txHash: t.txHash,
        amount: t.amount,
      }))
    : (onChainData?.transfers ?? [])
        .slice()
        .sort((a, b) => b.timestamp - a.timestamp)
        .map((t) => ({
          event:
            t.from === "0x0000000000000000000000000000000000000000"
              ? "Minted"
              : "Transferred",
          from: t.from,
          fromHandle: truncateAddress(t.from),
          to: t.to,
          toHandle: truncateAddress(t.to),
          timestamp: t.timestamp,
          txHash: t.txHash,
        }))

  // If the indexer has nothing AND metadata didn't resolve, the token is
  // either brand-new (not indexed yet / mid self-heal) or doesn't exist.
  // Probe the chain to tell them apart, so a non-existent token gets a real
  // "not found" instead of a blank artwork shell — without ever 404-ing a
  // real-but-unindexed token (the probe only says false on a confirmed
  // ERC-721 whose ownerOf reverts).
  //
  // A burned token (`meta.burned`) is a definitive nonexistence already
  // resolved from the tokenURI read — 404 it directly, even when a stale
  // metadata row still carries the old title/image, so it doesn't render as
  // a blank/ghost artwork. No extra chain probe needed.
  let notFound = false
  if (meta?.burned) {
    notFound = true
  } else if (!meta && !onChainData && !erc1155) {
    notFound = (await tokenExistsOnChain(contract, tokenId)) === false
  }

  return {
    notFound,
    title: meta?.name ?? `#${tokenId}`,
    description: meta?.description ?? "",
    creator,
    creatorHandle: creator ? truncateAddress(creator) : "",
    creatorAvatarUrl,
    owner,
    ownerHandle: owner ? truncateAddress(owner) : "",
    contract,
    tokenId,
    imageUrl,
    animationUrl,
    programUrl,
    metadataSourceUrl,
    artworkSourceUrl,
    muri,
    provenance,
    isErc1155,
    edition: isErc1155 ? erc1155!.totalSupply : null,
    ownerCount: isErc1155 ? erc1155!.ownerCount : null,
    // Mint protocol edition: surface the first-mint time so the client CTA can
    // derive the 24h window (closeAt = mintTime + 24h) without a chain read.
    isMint: !!mintInfo,
    mintTime: mintInfo?.mintTime ?? null,
    auctionSales,
  }
})

export async function generateMetadata({
  params,
}: {
  params: Params
}): Promise<Metadata> {
  const { handle, tokenId } = await params
  const data = await getTokenPageData(handle, tokenId)
  if (data.notFound) {
    return { title: `Token not found | ${SITE_TITLE}` }
  }
  // ENS name where one is indexed; falls back to the shortened address.
  const creator = data.creator
    ? await resolveDisplayName(data.creator).catch(() => data.creatorHandle)
    : "Unknown"
  const ogTitle = `${data.title} by ${creator} | ${SITE_TITLE}`
  const description = data.description || `${data.title} by ${creator}`
  return {
    title: `${data.title} by ${creator}`,
    description,
    openGraph: {
      title: ogTitle,
      description,
      images: [data.imageUrl],
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description,
      images: [data.imageUrl],
    },
  }
}

export default async function TokenPage({
  params,
}: {
  params: Params
}) {
  const { handle, tokenId } = await params

  // Crawlers (Twitterbot, Discord, Slack, etc.) only need OG metadata.
  // `generateMetadata` already produced the title + description + image
  // they care about; the body's RPC reads (auction state, settled-auction
  // bid history, ENS resolution across the provenance timeline) are all
  // wasted on a link unfurler. Short-circuit so a burst of unfurl traffic
  // can't fan out to RPC per crawler hit. Real users land on the full
  // path below.
  if (await isCrawler()) {
    return (
      <div className={s.page}>
        <p className={s.empty}>Loading token…</p>
      </div>
    )
  }

  const data = await getTokenPageData(handle, tokenId)

  // Non-existent token (e.g. an auction id pasted into the token slot) →
  // a clear "not found" instead of a blank artwork shell.
  if (data.notFound) {
    return (
      <div className={s.page}>
        <header className={s.head}><h1>Token not found</h1></header>
        <p className={s.empty}>
          Token #{tokenId} doesn&rsquo;t exist on contract {data.contract}.{" "}
          <Link href="/works" className={s.text}>All works</Link>
        </p>
      </div>
    )
  }

  const [auction, settledAuctionRaw, artistPage] = await Promise.all([
    getAuctionForToken(data.contract, tokenId).catch(() => null),
    getSettledAuctionForToken(data.contract, tokenId).catch(() => null),
    data.creator ? readArtistPage(data.creator).catch(() => null) : null,
  ])
  // The artist's own note from their published page, when they wrote one.
  const note = artistPage?.selection?.items.find(
    (item) => item.id === tokenKey({ contract: data.contract, tokenId }),
  )?.text
  const settledAuction = !auction ? settledAuctionRaw : null

  // Merge completed auction sales into the provenance timeline (ERC721 only;
  // ERC1155 is auction-free). The live auction's house is passed so its
  // escrow-in transfer is folded out alongside the settled escrow legs.
  let provenance: ProvenanceEntry[] = data.isErc1155
    ? data.provenance
    : mergeAuctionSalesIntoProvenance(
        data.provenance,
        data.auctionSales,
        auction?.marketAddress ?? null,
      )

  // Link the headline settled card to the exact auction it shows. The PND-only
  // settled lookup carries no auction id, so match it against the full sales
  // list by settle time + winner.
  const headlineSale = settledAuction
    ? data.auctionSales.find(
        (s) =>
          s.settledAtTime === settledAuction.settledAtTime &&
          s.winner.toLowerCase() === settledAuction.winner.toLowerCase(),
      )
    : undefined
  const headlineSaleHref = headlineSale
    ? `/auction/${headlineSale.marketAddress}/${headlineSale.auctionId}`
    : undefined

  // Upgrade truncated 0x… handles to ENS where available — for the creator,
  // the owner, AND every distinct address in the provenance timeline so the
  // history reads as `alice.eth → bob.eth ×3` instead of raw 0x….
  const addressSet = new Set<string>()
  if (data.creator) addressSet.add(data.creator.toLowerCase())
  if (data.owner) addressSet.add(data.owner.toLowerCase())
  for (const entry of provenance) {
    addressSet.add(entry.from.toLowerCase())
    if (entry.to) addressSet.add(entry.to.toLowerCase())
  }
  if (settledAuction) {
    if (settledAuction.seller) addressSet.add(settledAuction.seller.toLowerCase())
    if (settledAuction.winner) addressSet.add(settledAuction.winner.toLowerCase())
    for (const bid of settledAuction.bids) {
      addressSet.add(bid.bidder.toLowerCase())
    }
  }
  if (addressSet.size > 0) {
    const names = await resolveDisplayNames(Array.from(addressSet)).catch(
      () => new Map<string, string>(),
    )
    if (data.creator) {
      data.creatorHandle = names.get(data.creator.toLowerCase()) ?? data.creatorHandle
    }
    if (data.owner) {
      data.ownerHandle = names.get(data.owner.toLowerCase()) ?? data.ownerHandle
    }
    provenance = provenance.map((entry) => ({
      ...entry,
      fromHandle: names.get(entry.from.toLowerCase()) ?? entry.fromHandle,
      toHandle: entry.to
        ? names.get(entry.to.toLowerCase()) ?? entry.toHandle
        : entry.toHandle,
    }))
    if (settledAuction) {
      const sellerName = names.get(settledAuction.seller.toLowerCase())
      settledAuction.sellerDisplay = settledAuction.seller
        ? sellerName ?? truncateAddress(settledAuction.seller)
        : ""
      const winnerName = names.get(settledAuction.winner.toLowerCase())
      settledAuction.winnerDisplay = settledAuction.winner
        ? winnerName ?? truncateAddress(settledAuction.winner)
        : ""
      settledAuction.bids = settledAuction.bids.map((bid) => ({
        ...bid,
        bidderDisplay:
          names.get(bid.bidder.toLowerCase()) ?? truncateAddress(bid.bidder),
      }))
    }
  }

  const record = {
    title: data.title,
    artist: data.creator || null,
    contract: data.contract,
    tokenId: data.tokenId,
    standard: data.isErc1155 ? "ERC1155" : "ERC721",
    owner: data.owner || null,
    metadata: data.metadataSourceUrl,
    artwork: data.artworkSourceUrl,
    auction: auction ? { house: auction.marketAddress, auctionId: auction.auctionId } : null,
  }
  const inEscrow =
    !!auction && !!data.owner && auction.marketAddress.toLowerCase() === data.owner.toLowerCase()

  return (
    <>
      <section className={s.split}>
        <div className={s.showpiece}>
          <div className={s.display}>
            {data.programUrl ? (
              <WorkArt
                work={{
                  id: `${data.contract}:${data.tokenId}`,
                  title: data.title,
                  img: data.imageUrl,
                  text: "",
                  url: `/${data.contract}/${data.tokenId}`,
                  visible: true,
                  programUrl: data.programUrl,
                }}
              />
            ) : (
              <TokenMedia imageUrl={data.imageUrl} animationUrl={data.animationUrl} title={data.title} />
            )}
          </div>
        </div>

        <div className={s.copy}>
          <Link href="/works" className={s.back}><Icon name="arrow" angle={180} /> All works</Link>
          <h1>{data.title}</h1>
          {data.creator && (
            <Link href={`/artist/${data.creator}`} className={s.credit}>
              <bdi>{data.creatorHandle}</bdi> <Icon name="arrow" />
            </Link>
          )}
          {data.isErc1155 && data.edition != null && (
            <p className={s.edition}>Edition of {data.edition.toString()}</p>
          )}
          {note && <blockquote className={s.verse}>&ldquo;{note}&rdquo;</blockquote>}
          {data.description && (
            <p className={s.about} data-long={data.description.length > 600 || undefined}>
              {data.description}
            </p>
          )}
          {data.programUrl && (
            <div className={s.playing}>
              <span>Onchain program</span>
              <PlayButton />
            </div>
          )}

          {/* Live auction (Foundation NFTMarket or a sovereign auction
              house): bidding, settlement and seller controls. */}
          {auction && (
            <div className={s.market}>
              <AuctionPanel auction={auction} creator={data.creator || undefined} />
            </div>
          )}
          {!auction && settledAuction && (
            <div className={s.market}>
              <SettledAuctionSummary auction={settledAuction} auctionHref={headlineSaleHref} />
            </div>
          )}
          {/* Renders only for the current owner with a deployed house. */}
          {!auction && (
            <StartAuctionCTA
              nftContract={data.contract as `0x${string}`}
              tokenId={tokenId}
              tokenTitle={data.title}
              tokenStandard={data.isErc1155 ? "erc1155" : "erc721"}
            />
          )}
          {/* Live mint: Mint protocol (mint.vv.xyz) editions, while the 24h
              window is open. The contract enforces the real close. */}
          {data.isMint && data.mintTime != null && (
            <MintEditionCTA
              contract={data.contract as `0x${string}`}
              tokenId={tokenId}
              mintTime={data.mintTime}
            />
          )}

          <div className={s.rows}>
            {/* ERC1155 has no single owner. */}
            {!data.isErc1155 && data.owner && (inEscrow ? (
              <a href={`https://evm.now/address/${data.owner}`} target="_blank" rel="noreferrer" className={s.row}>
                <span>Held in escrow</span>
                <span>{escrowPlatformLabel(auction!)}&rsquo;s auction contract <Icon name="open" /></span>
              </a>
            ) : (
              <Link href={`/artist/${data.owner}`} className={s.row}>
                <span>Owner</span><span>{data.ownerHandle}</span>
              </Link>
            ))}
            <details className={s.details}>
              <summary className={s.row}>
                Provenance · Token #{data.tokenId} <Icon name="plus" />
              </summary>
              <div>
                {provenance.length > 0 && <div className={s.legacy}><Provenance entries={provenance} /></div>}
                <a href={`https://evm.now/address/${data.contract}`} target="_blank" rel="noopener noreferrer" className={s.row}>
                  <span>Artwork contract · {data.isErc1155 ? "ERC1155" : "ERC721"}</span>
                  <span>{truncateAddress(data.contract)} <Icon name="open" /></span>
                </a>
                {data.metadataSourceUrl && (
                  <a href={data.metadataSourceUrl} target="_blank" rel="noopener noreferrer" className={s.row}>
                    Metadata <Icon name="open" />
                  </a>
                )}
                {data.artworkSourceUrl && (
                  <a href={data.artworkSourceUrl} target="_blank" rel="noopener noreferrer" className={s.row}>
                    Artwork file <Icon name="open" />
                  </a>
                )}
              </div>
            </details>
            <WorkRecord record={record} className={s.row} />
          </div>

          {/* Onchain preservation overlay (MURI). Postgres-backed; only
              renders for tokens registered with the protocol. */}
          {data.muri && <div className={s.legacy}><MuriPreservationSection overlay={data.muri} /></div>}

          {/* Self-gates: visible to the token's owner/creator and to site
              admins. Rate-limited server-side. */}
          <div className={s.market}>
            <RefreshMetadataButton
              contract={data.contract}
              tokenId={data.tokenId}
              owner={data.owner}
              creator={data.creator}
            />
          </div>
        </div>
      </section>

      {/* "More from this artist on this contract" streams in below the
          fold so the primary auction render isn't blocked by the log scan. */}
      {data.creator && (
        <Suspense fallback={null}>
          <MoreFromContractSection
            contract={data.contract}
            creator={data.creator}
            creatorDisplay={data.creatorHandle}
            excludeTokenId={tokenId}
          />
        </Suspense>
      )}
    </>
  )
}

function escrowPlatformLabel(auction: AuctionState): string {
  switch (auction.source) {
    case "foundation":
      return "Foundation"
    case "sovereign":
      return auction.sellerDisplay
    case "superrareV2":
      return "SuperRare"
    case "transient":
      return "Transient"
    default:
      return "this"
  }
}

