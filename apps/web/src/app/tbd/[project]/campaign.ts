import { cache } from "react"
import { notFound } from "next/navigation"
import { createPublicClient, getAddress, http, isAddress } from "viem"
import { sepolia } from "viem/chains"
import { getArtistIdentity } from "@/lib/artist-queries"
import { readCampaign } from "@/lib/tbd-collector"

export type Props = { params: Promise<{ project: string }> }

export const loadCampaign = cache(async (slug: string) => {
  if (process.env.NEXT_PUBLIC_USE_SEPOLIA !== "1" || !isAddress(slug)) notFound()
  const client = createPublicClient({
    chain: sepolia,
    transport: http(process.env.TBD_SEPOLIA_RPC_URL || process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL ||
      "https://ethereum-sepolia-rpc.publicnode.com", { batch: true, retryCount: 1, timeout: 7000 }),
  })
  const campaign = await readCampaign(client, getAddress(slug)).catch(error => {
    if (error.message === "Unknown campaign") notFound()
    throw error
  })
  const identity = await getArtistIdentity(campaign.address).catch(() => null)
  const artist = identity?.ensName || campaign.address.slice(0, 6) + "…" + campaign.address.slice(-4)
  return { campaign, artist }
})
