import type { Metadata } from "next"
import { artistMetadata, workCount } from "@/lib/artist-metadata"
import { shortAddress } from "@/lib/collection"
import { Suspense } from "react"
import { redirect } from "next/navigation"
import type { Address } from "viem"
import { getArtistGalleryPage, getArtistIdentity, resolveEnsAddress } from "@/lib/artist-queries"
import { getArtistFndAuctionMap, getArtistSovereignAuctionMap } from "@/lib/auctions"
import { tokenKey } from "@/lib/artist-page"
import { formatEther } from "viem"
import Link from "next/link"
import { getSovereignHouseOf } from "@/lib/sovereign-house"
import { getCachedTokenRefs } from "@/lib/artist-cache"
import { isCrawler } from "@/lib/crawler"
import { withSingleFlight } from "@/lib/single-flight"
import { ArtistHeader } from "@/components/artist/ArtistHeader"
import { ArtistGallery } from "@/components/artist/ArtistGallery"
import { CatalogSection } from "@/components/artist/CatalogSection"
import { sql } from "@/lib/db"
import { editorialPage, presentation } from "@/lib/artist-presentation"
import { readArtistPage } from "@/lib/artist-page-store"
import { Folio } from "@/components/artist-page/Folio"

const INITIAL_PAGE_SIZE = 24

type Params = Promise<{ address: string }>

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/

async function resolveParam(raw: string): Promise<string | null> {
  const decoded = decodeURIComponent(raw)
  if (ADDRESS_RE.test(decoded)) return decoded.toLowerCase()

  // Try ENS resolution
  const resolved = await resolveEnsAddress(decoded)
  return resolved?.toLowerCase() ?? null
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { address: raw } = await params
  const fallback = (!sql || raw === "anton-dubrovin") && editorialPage(raw)
  if (fallback && fallback.items.length) {
    return artistMetadata({
      id: fallback.address, name: fallback.name,
      description: fallback.statement || workCount(fallback.items.length) + " by " + fallback.name,
    })
  }
  const address = await resolveParam(raw)

  if (!address) {
    return { title: "Artist not found", robots: { index: false, follow: false } }
  }

  try {
    const [identity, refs, stored] = await Promise.all([
      getArtistIdentity(address),
      getCachedTokenRefs(address),
      readArtistPage(address),
    ])
    const name = stored.selection?.name || identity.displayName
    return artistMetadata({
      id: address, name, revision: stored.revision,
      description: stored.selection?.statement || workCount(refs.length) + " by " + name,
      empty: !refs.length,
    })
  } catch {
    const name = shortAddress(address)
    return artistMetadata({ id: address, name, description: "Art by " + name + " on PND" })
  }
}

export default async function ArtistPage({ params }: { params: Params }) {
  const { address: raw } = await params
  const decoded = decodeURIComponent(raw)
  if (!sql || decoded === "anton-dubrovin") {
    const page = editorialPage(decoded)
    if (page.items.length) return <Folio page={page} editorial />
  }
  const address = await resolveParam(raw)

  if (!address) {
    return (
      <div className="mx-auto max-w-[2000px] px-6 py-12 text-center">
        <h1 className="text-2xl font-semibold">Not Found</h1>
        <p className="text-gray-500 mt-2">
          Could not resolve &ldquo;{decoded}&rdquo; to an Ethereum address.
        </p>
      </div>
    )
  }

  // If user navigated via ENS name, redirect to the canonical address URL
  if (!ADDRESS_RE.test(decoded)) {
    redirect(`/artist/${address}`)
  }

  return (
    <Suspense fallback={<ArtistFetchFallback />}>
      <ArtistPageBody address={address} />
    </Suspense>
  )
}

async function ArtistPageBody({ address }: { address: string }) {
  // Link previews need metadata only. Avoid loading the artist's full inventory for bots.
  if (await isCrawler()) return <ArtistCrawlerShell />

  const [identity, firstPage] = await Promise.all([
    getArtistIdentity(address),
    withSingleFlight(`artist-gallery:${address.toLowerCase()}:0:${INITIAL_PAGE_SIZE}`, () =>
      getArtistGalleryPage(address, 0, INITIAL_PAGE_SIZE),
    ),
  ])

  const { page, published, enabled } = await presentation(address, identity.displayName, firstPage.tokens)
  // Respect an artist's opt-out even when their saved preferences fail to load.
  const showAuctions = enabled && page.sales
  const featured = published && page.items.some(item => item.visible)
  return (
    <>
      {featured && <Folio page={page} />}
      <section className="pnd-records">
        <ArtistHeader identity={identity} totalWorks={firstPage.total} featured={featured} />
        {showAuctions && (
          <Suspense fallback={null}>
            <ArtistAuctions address={address} />
          </Suspense>
        )}
        <div className="mt-10">
          <ArtistGallery artistAddress={address} initialPage={firstPage} showAuctions={showAuctions} />
        </div>
        <div className="mt-12">
          <CatalogSection address={address as Address} />
        </div>
      </section>
    </>
  )
}

// The auction maps cover everything for sale by this wallet. Intersect with
// the artist's full index so collected pieces aren't presented as their work.
async function ArtistAuctions({ address }: { address: string }) {
  const [refs, sovereign, foundation] = await Promise.all([
    getCachedTokenRefs(address),
    getArtistSovereignAuctionMap(address).catch(() => null),
    getArtistFndAuctionMap(address).catch(() => null),
  ])
  const lots = refs.flatMap((ref) => {
    const id = tokenKey(ref)
    const auction = sovereign?.[id] ?? foundation?.[id]
    if (!auction || auction.bucket === "ending") return []
    return [{ ...ref, id, auction }]
  })
  if (!lots.length && sovereign && foundation) return null

  // Fetch names only. Returning full media for every listing can dwarf the
  // first page of works, especially for artists who publish onchain programs.
  const house = sovereign && Object.keys(sovereign).length ? await getSovereignHouseOf(address).catch(() => null) : null
  const names = sql && lots.length ? await sql<{ contract: string; token_id: string; name: string }[]>`
    SELECT contract, token_id, name FROM token_metadata
    WHERE (contract, token_id) IN (
      SELECT * FROM unnest(${lots.map(lot => lot.contract.toLowerCase())}::text[], ${lots.map(lot => lot.tokenId)}::text[])
    )
  `.catch(() => []) : []
  const titles = new Map(names.map(row => [row.contract + ":" + row.token_id, row.name]))
  const rows = lots.map(({ contract, tokenId, collectionName, id, auction }) => {
    const reserve = auction.bucket === "listed"
    return (
      <Link key={id} href={`/${contract}/${tokenId}`} prefetch={false}
        className="flex flex-wrap items-baseline justify-between gap-2 py-3 border-b border-[var(--rule)]">
        <span className="break-words min-w-0">{titles.get(id) || `${collectionName || shortAddress(contract)} #${tokenId}`}</span>
        <span>{reserve ? "Reserve" : "Top bid"} {formatEther(BigInt(reserve ? auction.reservePrice : auction.amount))} ETH ↗</span>
      </Link>
    )
  })
  return (
    <section className="mt-10">
      <div className="flex items-baseline gap-4">
        <h2 className="text-2xl">Current auctions</h2>
        {house && <a className="text-sm" href={`https://evm.now/address/${house}`} target="_blank" rel="noreferrer">Auction house ↗</a>}
      </div>
      {(!sovereign || !foundation) && <p className="text-sm">Some auctions could not load.</p>}
      {rows.slice(0, 5)}
      {rows.length > 5 && (
        <details className="mt-4">
          <summary>Show {rows.length - 5} more</summary>
          {rows.slice(5)}
        </details>
      )}
    </section>
  )
}

/**
 * Minimal HTML shell served to crawlers. The OG metadata in the head
 * (from `generateMetadata`) is what they actually consume; the body
 * just needs to be valid HTML with the artist's name surfaced as plain
 * text so the page reads sensibly if someone scrapes it for indexing.
 */
function ArtistCrawlerShell() {
  return (
    <div className="mx-auto max-w-[2000px] px-6 py-12">
      <p className="text-sm text-gray-500">Loading artist page…</p>
    </div>
  )
}

/**
 * Loading state shown while `ArtistPageBody` is fetching. Mirrors the
 * structure of `loading.tsx` (the route-level fallback).
 */
function ArtistFetchFallback() {
  return (
    <div className="mx-auto max-w-[2000px] px-6 py-12">
      <div className="flex items-center gap-6">
        <div className="h-20 w-20 rounded-full skeleton" />
        <div className="space-y-3">
          <div className="h-7 w-48 rounded skeleton" />
          <div className="h-4 w-32 rounded skeleton" />
        </div>
      </div>

      <div className="mt-12 text-center">
        <p className="text-sm text-gray-600 animate-pulse">Loading artist.</p>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="space-y-3">
            <div className="aspect-[4/5] rounded-lg skeleton" />
            <div className="h-4 w-3/4 rounded skeleton" />
            <div className="h-3 w-1/2 rounded skeleton" />
          </div>
        ))}
      </div>
    </div>
  )
}
