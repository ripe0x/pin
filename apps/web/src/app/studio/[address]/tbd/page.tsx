import { isAddress, type Address } from "viem"
import { notFound } from "next/navigation"
import { sql } from "@/lib/db"
import { StudioCampaigns } from "@/components/tbd/StudioCampaigns"

export const dynamic = "force-dynamic"
export default async function Page({ params }: { params: Promise<{ address: string }> }) {
  const artist = (await params).address.toLowerCase()
  if (!isAddress(artist)) notFound()
  const rows = sql ? await sql`select project from tbd_sepolia_projects where artist = ${artist}
    or pending_artist = ${artist} order by project`.catch(() => null) : null
  return <StudioCampaigns artist={artist} addresses={rows?.map(r => r.project as Address) ?? []} indexed={!!rows}/>
}
