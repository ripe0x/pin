import Link from "next/link"
import { notFound } from "next/navigation"
import { BulkDelistPanel } from "@/components/listings/BulkDelistPanel"

/**
 * Listings on other platforms: the same BulkDelistPanel /delist mounts,
 * plus the entry into the migrate flow. This is where the old
 * artist-page BulkDelistPanel + MigrationBanner moved.
 */

type Params = Promise<{ address: string }>

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/

export default async function StudioListingsPage({
  params,
}: {
  params: Params
}) {
  const { address: raw } = await params
  const address = decodeURIComponent(raw).toLowerCase()
  if (!ADDRESS_RE.test(address)) notFound()

  return (
    <div className="space-y-6">
      <header className="space-y-1.5">
        <h2 className="pnd-tool-heading">
          Listings on other platforms
        </h2>
        <p className="text-sm text-gray-500 leading-relaxed">
          Your active listings on Foundation and SuperRare. Cancel them
          here — gas only, nothing routes through this site.
        </p>
      </header>

      <div className="flex flex-wrap gap-5 underline">
        <Link href={`/studio/${address}/migrate`}>Move listings to your auction house</Link>
        <Link href="/guides/delist">How to cancel listings</Link>
      </div>
      <BulkDelistPanel artistAddress={address} showEmptyState />
    </div>
  )
}
