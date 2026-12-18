import type { Metadata } from "next"
import { artistMetadata, workCount } from "@/lib/artist-metadata"
import { shortAddress } from "@/lib/collection"
import { Suspense } from "react"
import { redirect } from "next/navigation"
import type { Address } from "viem"
import { getArtistGalleryPage, getArtistIdentity, resolveEnsAddress } from "@/lib/artist-queries"
import { getActiveAuctionCount } from "@/lib/auctions"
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
import { StudioBar } from "@/components/artist/StudioBar"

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
  // Crawlers (Twitterbot, Discord, Slack, etc.) only need the OG metadata
  // produced by `generateMetadata` — they don't render the gallery,
  // can't bid, and don't care about live state. Skipping the body
  // entirely keeps a burst of link-unfurl requests from cold-firing
  // `getArtistGalleryPage` (token discovery + multicall enrichment) and
  // `getActiveAuctionCount` (sovereign house log scan) per crawler hit.
  // Real users land on the full path below.
  if (await isCrawler()) {
    return <ArtistCrawlerShell />
  }

  // SSR only the first page: identity + first 24 tokens + active-auction
  // count (null when the artist has no sovereign house). Subsequent gallery
  // pages load client-side via /api/artist/[address]/tokens?page=N.
  //
  // Each expensive call is wrapped in `withSingleFlight` so that a burst
  // of concurrent same-artist renders (e.g., a Discord/Twitter share that
  // funnels 50 visitors at the same artist within seconds) collapses to
  // one cold-cache fetch followed by N-1 cache hits, instead of N
  // parallel RPC fan-outs racing each other to populate the same caches.
  // `getArtistIdentity` is already cached and cheap, so it's left bare.
  const [identity, firstPage, activeAuctionCount, sovereignHouse] = await Promise.all([
    getArtistIdentity(address),
    withSingleFlight(`artist-gallery:${address.toLowerCase()}:0:${INITIAL_PAGE_SIZE}`, () =>
      getArtistGalleryPage(address, 0, INITIAL_PAGE_SIZE),
    ),
    withSingleFlight(`artist-auctions:${address.toLowerCase()}`, () =>
      getActiveAuctionCount(address),
    ).catch(() => null),
    getSovereignHouseOf(address).catch(() => null),
  ])

  // Only surface the auction count when the artist has actually deployed a
  // sovereign auction house — otherwise the indexer's "0 active auctions" is
  // noise. null hides the element in ArtistHeader.
  const activeAuctions = sovereignHouse ? activeAuctionCount : null
  const { page } = await presentation(address, identity.displayName, firstPage.tokens)
  const featured = page.items.length > 0
  const records = (
    <div className="py-10">
      <ArtistHeader identity={identity} totalWorks={firstPage.total} activeAuctions={activeAuctions} />

      <div className="mt-12">
        <ArtistGallery artistAddress={address} initialPage={firstPage} />
      </div>

      <div className="mt-12">
        <CatalogSection address={address as `0x${string}`} />
      </div>
    </div>
  )
  return (
    <>
      {featured && <Folio page={page} />}
      <section className="pnd-records">
        <StudioBar artistAddress={address} />
        {featured ? (
          <details>
            <summary>All indexed works ({firstPage.total})</summary>
            {records}
          </details>
        ) : (
          records
        )}
      </section>
    </>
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
