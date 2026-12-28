import type { Metadata } from "next"
import { notFound } from "next/navigation"
import Link from "next/link"
import type { Address } from "viem"
import { getCachedCatalog } from "@/lib/catalog-cache"
import { catalogRecordKey } from "@/lib/catalog-record-key"
import {
  getImportSource,
  listImportSourcesForArtist,
} from "@/lib/import-sources"
import type { ImportSource } from "@/lib/import-sources/types"
import { LazyImportPlanner } from "@/components/catalog/LazyImportPlanner"

/**
 * Batch import page (moved from /artist/[address]/import, which now
 * redirects here). Picks an import source (artist-specific adapters
 * like Brinkman's bespoke registry, or the generic `pnd-indexed`
 * adapter that prefills from our own indexer), normalizes against the
 * onchain Catalog, and hands the plan to <ImportPlanner> for review +
 * signing. Reachable at `/studio/[address]/catalog/import?source=<id>`.
 * Default source is the first applicable in registry order.
 */

type Params = Promise<{ address: string }>
type SearchParams = Promise<{ source?: string }>

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/

export const metadata: Metadata = {
  title: "Import to Catalog",
  robots: { index: false, follow: false },
}

export default async function ImportPage({
  params,
  searchParams,
}: {
  params: Params
  searchParams: SearchParams
}) {
  const { address: raw } = await params
  const { source: requestedSourceId } = await searchParams
  const address = decodeURIComponent(raw).toLowerCase()
  if (!ADDRESS_RE.test(address)) notFound()

  const sources = listImportSourcesForArtist(address as Address)
  if (sources.length === 0) {
    // pnd-indexed is unconditional, so this should be unreachable in
    // practice — but keep the empty-state branch so the page can't
    // crash if the provider list is ever pruned.
    return (
      <div className="py-16 text-center">
        <h2 className="pnd-tool-heading">No import source available</h2>
        <p className="text-gray-500 mt-3">
          We don&rsquo;t have any import source configured for{" "}
          <span className="font-mono text-xs">{address}</span>.
        </p>
      </div>
    )
  }

  const source =
    (requestedSourceId
      ? sources.find((s) => s.id === requestedSourceId)
      : null) ??
    getImportSource(address as Address, sources[0].id)!

  const existing = await getCachedCatalog(address)

  return (
    <div>
      {sources.length > 1 && (
        <SourcePicker
          sources={sources}
          currentId={source.id}
          artistAddress={address as Address}
        />
      )}
      <LazyImportPlanner
        artist={address as Address}
        sourceId={source.id}
        sourceName={source.displayName}
        sourceUrl={source.sourceUrl}
        recordKey={catalogRecordKey(existing)}
      />
    </div>
  )
}

function SourcePicker({
  sources,
  currentId,
  artistAddress,
}: {
  sources: ImportSource[]
  currentId: string
  artistAddress: Address
}) {
  return (
    <div className="pt-2 pb-4">
      <p className="pnd-tool-label mb-2">
        Source
      </p>
      <div className="inline-flex flex-wrap border border-gray-200 rounded-md overflow-hidden text-xs">
        {sources.map((s) => {
          const active = s.id === currentId
          return (
            <Link
              key={s.id}
              href={`/studio/${artistAddress}/catalog/import?source=${s.id}`}
              className={`px-3 py-2 transition-colors ${
                active
                  ? "bg-fg text-bg"
                  : "bg-surface text-gray-700 hover:bg-gray-100"
              }`}
            >
              {s.displayName}
            </Link>
          )
        })}
      </div>
    </div>
  )
}
