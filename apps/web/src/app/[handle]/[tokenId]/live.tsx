import { cache, Suspense } from "react"
import Link from "next/link"
import type { Address } from "viem"
import { Icon } from "@/components/artist-page/PageChrome"
import { AuctionPanel } from "@/components/auction/AuctionPanel"
import { SettledAuctionSummary } from "@/components/auction/SettledAuctionSummary"
import { StartAuctionCTA } from "@/components/auction/StartAuctionCTA"
import s from "@/components/discovery/pages.module.css"
import { Provenance } from "@/components/Provenance"
import { HistoryLookup } from "@/components/token/HistoryLookup"
import { RefreshMetadataButton } from "@/components/token/RefreshMetadataButton"
import { getArtistIdentity, resolveDisplayNames } from "@/lib/artist-queries"
import { getAuctionForToken, type AuctionState } from "@/lib/auctions"
import { shortAddress } from "@/lib/collection"
import { within } from "@/lib/db"
import { getSettledAuctionForToken } from "@/lib/indexer-queries"
import { readTokenCreatorOnchain } from "@/lib/onchain-discovery"
import { getCurrentOwner } from "@/lib/onchain"
import { provenanceEntries } from "@/lib/provenance"
import { getWorkHistory, type WorkRecord } from "@/lib/work-record"

type Ref = { contract: string; tokenId: string }

// How long a section may take before it is left out or offers a retry. The
// artwork is already on screen by then.
const WAIT_MS = 4_000

const readAuction = cache((contract: string, tokenId: string) =>
  within(getAuctionForToken(contract, tokenId), WAIT_MS))
const readHistory = cache((contract: string, tokenId: string) =>
  within(getWorkHistory(contract, tokenId), WAIT_MS))

/** The stored name, or a short address that upgrades if one is found. */
export function ArtistName({ creator }: { creator: NonNullable<WorkRecord["creator"]> }) {
  const short = <bdi>{creator.name ?? shortAddress(creator.address)}</bdi>
  if (creator.name || creator.looked) return short
  return <Suspense fallback={short}><FoundName address={creator.address} /></Suspense>
}

async function FoundName({ address }: { address: string }) {
  const found = await within(getArtistIdentity(address), 2_500).catch(() => null)
  return <bdi>{found?.ensName ?? shortAddress(address)}</bdi>
}

/** Nothing stored names the artist, so ask the contract. */
export async function UncreditedWork({ contract, tokenId }: Ref) {
  const address = await within(readTokenCreatorOnchain(contract, tokenId), WAIT_MS).catch(() => null)
  if (!address) return null
  return (
    <Link prefetch={false} href={`/artist/${address}`} className={s.credit}>
      <Suspense fallback={<bdi>{shortAddress(address)}</bdi>}><FoundName address={address} /></Suspense>{" "}
      <Icon name="arrow" />
    </Link>
  )
}

export async function Edition({ contract, tokenId }: Ref) {
  const history = await readHistory(contract, tokenId).catch(() => null)
  return history?.supply ? <p className={s.edition}>Edition of {history.supply}</p> : null
}

/** Live auction, last sale, or the owner's way to start an auction. */
export async function Market({ contract, tokenId, title, creator, isErc1155 }: Ref & {
  title: string
  creator?: string
  isErc1155: boolean
}) {
  let auction: AuctionState | null
  try {
    auction = await readAuction(contract, tokenId)
  } catch {
    // "No auction" and "could not check" lead to different actions.
    return (
      <div className={s.market}>
        <p className={s.row}>
          <span>Auction status didn’t load.</span>
          <a href={`/${contract}/${tokenId}`}>Try again</a>
        </p>
      </div>
    )
  }
  if (auction) {
    return <div className={s.market}><AuctionPanel auction={auction} creator={creator} /></div>
  }

  const settled = await getSettledAuctionForToken(contract, tokenId).catch(() => null)
  let href: string | undefined
  if (settled) {
    const [history, names] = await Promise.all([
      readHistory(contract, tokenId).catch(() => null),
      resolveDisplayNames([settled.seller, settled.winner, ...settled.bids.map((bid) => bid.bidder)]),
    ])
    const name = (address: string) => address && (names.get(address.toLowerCase()) ?? shortAddress(address))
    settled.sellerDisplay = name(settled.seller)
    settled.winnerDisplay = name(settled.winner)
    settled.bids = settled.bids.map((bid) => ({ ...bid, bidderDisplay: name(bid.bidder) }))
    // The settled read carries no auction id, so match it in the sales list.
    const sale = history?.sales.find((x) =>
      Number(x.time) === settled.settledAtTime && x.to.toLowerCase() === settled.winner.toLowerCase())
    if (sale) href = `/auction/${sale.market}/${sale.auction}`
  }
  return (
    <>
      {settled && <div className={s.market}><SettledAuctionSummary auction={settled} auctionHref={href} /></div>}
      <div className={s.market}>
        {/* Renders only for the current owner with a deployed house. */}
        <StartAuctionCTA
          nftContract={contract as Address}
          tokenId={tokenId}
          tokenTitle={title}
          tokenStandard={isErc1155 ? "erc1155" : "erc721"}
        />
      </div>
    </>
  )
}

const readOwner = cache(async (contract: string, tokenId: string) => {
  const history = await readHistory(contract, tokenId).catch(() => null)
  const owner = history?.owner ??
    await within(getCurrentOwner(contract as Address, BigInt(tokenId)), 2_500).catch(() => null)
  return owner ? { address: owner, name: history?.names[owner] } : null
})

export async function Ownership({ contract, tokenId }: Ref) {
  const [owner, auction] = await Promise.all([
    readOwner(contract, tokenId),
    readAuction(contract, tokenId).catch(() => null),
  ])
  if (!owner) return null
  if (auction?.marketAddress.toLowerCase() === owner.address) {
    return (
      <a href={`https://evm.now/address/${owner.address}`} target="_blank" rel="noreferrer" className={s.row}>
        <span>Held in escrow</span>
        <span>{escrowPlatformLabel(auction)}&rsquo;s auction contract <Icon name="open" /></span>
      </a>
    )
  }
  return (
    <Link prefetch={false} href={`/artist/${owner.address}`} className={s.row}>
      <span>Owner</span>
      <span>{owner.name ?? (await resolveDisplayNames([owner.address])).get(owner.address)}</span>
    </Link>
  )
}

export async function History({ contract, tokenId, isErc1155 }: Ref & { isErc1155: boolean }) {
  const [history, auction] = await Promise.all([
    readHistory(contract, tokenId).catch(() => null),
    readAuction(contract, tokenId).catch(() => null),
  ])
  // Tokens outside the worker's scan have no stored transfers. Read those from
  // the chain only when somebody opens this panel.
  if (!history || (!isErc1155 && !history.moves.length)) {
    return <HistoryLookup contract={contract} tokenId={tokenId} />
  }
  const entries = provenanceEntries(history, isErc1155, auction?.marketAddress)
  return entries.length ? <div className={s.legacy}><Provenance entries={entries} /></div> : null
}

/** Visible to the token's owner or creator and to site admins. */
export async function OwnerTools({ contract, tokenId, creator }: Ref & { creator: string }) {
  const owner = await readOwner(contract, tokenId)
  return (
    <div className={s.market}>
      <RefreshMetadataButton contract={contract} tokenId={tokenId} owner={owner?.address ?? ""} creator={creator} />
    </div>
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
