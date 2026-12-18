import Link from "next/link"
import { notFound } from "next/navigation"
import { studioToolHref } from "@/lib/studio-tools"
import { SitePanel } from "@/components/sites/SitePanel"

type Params = Promise<{ address: string }>

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/

export default async function StudioSitePage({ params }: { params: Params }) {
  const { address: raw } = await params
  const address = decodeURIComponent(raw).toLowerCase()
  if (!ADDRESS_RE.test(address)) notFound()

  return (
    <div className="space-y-6">
      <header className="space-y-1.5">
        <h2 className="text-xl font-semibold tracking-tight">Your site</h2>
        <p className="text-sm text-gray-500 leading-relaxed">
          Your auctions run on Ethereum. Collectors can bid on your site and on PND.
          Both sites send bids to your auction house.
        </p>
        <Link href="/sites" className="inline-block text-sm underline underline-offset-4">
          How artist sites work →
        </Link>
      </header>

      <SitePanel key={address} artistAddress={address} />

      <Link href={studioToolHref(address, "artist-page")} className="inline-block text-sm underline underline-offset-4">
        Edit your artist page →
      </Link>
    </div>
  )
}
