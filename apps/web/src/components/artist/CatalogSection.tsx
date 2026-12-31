import Link from "next/link"
import type { Address } from "viem"
import { within } from "@/lib/db"
import { getCachedCatalog } from "@/lib/catalog-cache"
import { getContractThumbnails } from "@/lib/catalog-thumbs"
import { CatalogContractsSection } from "@/components/catalog/CatalogContractsSection"
import { CatalogTokensSection } from "@/components/catalog/CatalogTokensSection"
import { CatalogRangesSection } from "@/components/catalog/CatalogRangesSection"

/**
 * Renders the artist's on-chain record (from Catalog) as a
 * compact subsection on `/artist/[address]`. Reads through the same
 * `getCachedCatalog` cache the `/record/[address]` page uses, so a
 * record-page visit and an artist-page visit share one cache entry.
 *
 * Returns `null` when the record is empty so cold artists don't see an
 * empty section. The full public record lives at `/catalog/[address]`;
 * the artist's management view is `/studio/[address]/catalog`.
 */
export async function CatalogSection({
  address,
}: {
  address: Address
}) {
  // One section of the artist page: leave it out if it cannot load.
  const record = await within(getCachedCatalog(address.toLowerCase()), 5_000).catch(() => null)
  if (!record) return null
  const empty =
    record.contracts.length === 0 &&
    record.tokens.length === 0 &&
    record.tokenRanges.length === 0
  if (empty) return null

  const contractAddressesForThumbs = Array.from(
    new Set([
      ...record.contracts,
      ...record.tokenRanges.map((r) => r.contractAddress),
    ]),
  )
  const thumbnails = await getContractThumbnails(contractAddressesForThumbs).catch(() => ({}))

  return (
    <section className="space-y-6">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-semibold">Artist catalog</h2>
        <Link
          href={`/catalog/${address.toLowerCase()}`}
          className="text-xs text-gray-500 hover:text-gray-900 underline-offset-2 hover:underline"
        >
          Full record →
        </Link>
      </div>

      {record.contracts.length > 0 && (
        <div className="space-y-2">
          <SubHeader
            title="Contracts"
            count={record.contracts.length}
          />
          <CatalogContractsSection
            contracts={record.contracts}
            thumbnails={thumbnails}
          />
        </div>
      )}

      {record.tokens.length > 0 && (
        <div className="space-y-2">
          <SubHeader
            title="Tokens"
            count={record.tokens.length}
          />
          <CatalogTokensSection tokens={record.tokens} />
        </div>
      )}

      {record.tokenRanges.length > 0 && (
        <div className="space-y-2">
          <SubHeader
            title="Token ranges"
            count={record.tokenRanges.length}
          />
          <CatalogRangesSection
            ranges={record.tokenRanges}
            thumbnails={thumbnails}
          />
        </div>
      )}

      <p className="text-xs text-gray-400">
        Declared by the artist on the public Catalog. Inclusion
        here means this address added the pointer; it is not a proof of
        authorship or ownership.
      </p>
    </section>
  )
}

function SubHeader({ title, count }: { title: string; count: number }) {
  return (
    <div className="flex items-baseline justify-between">
      <h3 className="text-sm font-medium text-gray-700">{title}</h3>
      <span className="text-xs text-gray-500">
        {count} {count === 1 ? "entry" : "entries"}
      </span>
    </div>
  )
}
