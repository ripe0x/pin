import Link from "next/link"
import { PendingRelists } from "@/components/migrate/PendingRelists"
import { notFound } from "next/navigation"
import { DeployHouseCTA } from "@/components/auction/DeployHouseCTA"
import { StartSingleAuctionCard } from "@/components/auction/StartSingleAuctionCard"
import { StudioPendingRefunds } from "@/components/auction/StudioPendingRefunds"
import { UpgradeHouseBanner } from "@/components/auction/UpgradeHouseBanner"
import { SovereignBulkPanel } from "@/components/listings/SovereignBulkPanel"

/**
 * Sovereign auction house management. The heavy loads in
 * SovereignBulkPanel (per-token ownerOf sweep + AuctionCreated log
 * scan) used to fire on every visit the artist paid to their own
 * public page; they now run only when this tab is deliberately opened.
 */

type Params = Promise<{ address: string }>

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/

export default async function StudioAuctionsPage({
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
        <h2 className="pnd-tool-heading">Sales</h2>
        <nav className="flex flex-wrap gap-x-6 gap-y-3 pt-3 underline" aria-label="Sales">
          <Link prefetch={false} href={`/studio/${address}/listings`}>Foundation and SuperRare listings</Link>
          <Link href="/sites">Run your own auction site</Link>
          <Link href="/auctions#auction-guide">How auctions work</Link>
        </nav>
      </header>

      {/* Works canceled during a move whose new listing never landed. */}
      <PendingRelists artistAddress={address} />

      {/* Renders only when the V2 factory is live and a V1 house exists. */}
      <UpgradeHouseBanner artistAddress={address} />

      {/* Any refund owed to the connected wallet on either house generation. */}
      <StudioPendingRefunds artistAddress={address} />

      {/* Renders only when no house is deployed yet. */}
      <DeployHouseCTA artistAddress={address} />

      {/* Link activates only once the house exists. */}
      <StartSingleAuctionCard artistAddress={address} />

      {/* Bulk list + cancel pending; renders only when a house exists. */}
      <SovereignBulkPanel artistAddress={address} />
    </div>
  )
}
