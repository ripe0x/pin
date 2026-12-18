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
        <h2 className="text-xl font-semibold tracking-tight">Auction hosting</h2>
        <p className="text-sm text-gray-500 leading-relaxed">
          PND hosts your auctions. You can also run a site that accepts bids on
          the same auction contract.
        </p>
        <Link href="/sites" className="inline-block text-sm underline underline-offset-4">
          Compare hosting options →
        </Link>
      </header>

      <SitePanel key={address} artistAddress={address} />

      <Link href={studioToolHref(address, "artist-page")} className="inline-block text-sm underline underline-offset-4">
        Edit your artist page →
      </Link>
    </div>
  )
}
