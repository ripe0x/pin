import type { Metadata } from "next"
import { artistMetadata, workCount } from "@/lib/artist-metadata"
import { shortAddress } from "@/lib/collection"
import { Suspense } from "react"
import { notFound, redirect } from "next/navigation"
import { isAddress, type Address } from "viem"
import { resolveArtistParam } from "@/lib/artist-param"
import { getArtistOverview } from "@/lib/artist-queries"
import { getArtistSovereignAuctionMap } from "@/lib/auctions"
import { getSovereignHouseOf } from "@/lib/sovereign-house"
import { isCrawler } from "@/lib/crawler"
import { ArtistHeader } from "@/components/artist/ArtistHeader"
import { ArtistGallery } from "@/components/artist/ArtistGallery"
import { CatalogSection } from "@/components/artist/CatalogSection"
import { sql, within } from "@/lib/db"
import { editorialPage } from "@/lib/artist-presentation"
import { Folio } from "@/components/artist-page/Folio"

type Params = Promise<{ address: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { address: raw } = await params
  const fallback = (!sql || raw === "anton-dubrovin") && editorialPage(raw)
  if (fallback && fallback.items.length) {
    return artistMetadata({
      id: fallback.address, name: fallback.name,
      description: fallback.statement || workCount(fallback.items.length) + " by " + fallback.name,
    })
  }
  const address = await resolveArtistParam(raw).catch(() => undefined)
  if (address === undefined) return { title: decodeURIComponent(raw) }

  if (!address) {
    return { title: "Artist not found", robots: { index: false, follow: false } }
  }

  try {
    const { identity, firstPage } = await getArtistOverview(address)
    const name = identity.displayName
    return artistMetadata({
      id: address, name,
      description: identity.bio || workCount(firstPage.total) + " by " + name,
      empty: !firstPage.total,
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
  const address = await resolveArtistParam(raw)

  if (!address) notFound()

  // If user navigated via ENS name, redirect to the canonical address URL
  if (!isAddress(decoded, { strict: false })) {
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

  const [{ identity, firstPage }, house] = await Promise.all([
    getArtistOverview(address),
    // Look up the house only for artists with a lot in it. It is one link in
    // the header, so it must not hold up works that are ready to show.
    within(getArtistSovereignAuctionMap(address)
      .then((lots) => (Object.keys(lots).length ? getSovereignHouseOf(address) : null)), 1_500)
      .catch(() => null),
  ])

  return (
    <section className="pnd-records">
      <ArtistHeader identity={identity} totalWorks={firstPage.total} house={house} />
      <div className="mt-10">
        <ArtistGallery artistAddress={address} initialPage={firstPage} />
      </div>
      <div className="mt-12">
        <Suspense fallback={null}>
          <CatalogSection address={address as Address} />
        </Suspense>
      </div>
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
