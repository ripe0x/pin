"use client"

import Link from "next/link"
import { useResolvedArtistHouse } from "@/components/auction/useResolvedArtistHouse"

/**
 * "List a single work" card on the studio auctions tab. The link only
 * activates once the artist's Sovereign auction house exists —
 * /auction/new is useless without one, and sending a fresh artist
 * there before deploying reads as a dead end.
 *
 * Uses the same houseOf read DeployHouseCTA and SovereignBulkPanel
 * already fire on this page; wagmi dedupes, so this adds zero RPC.
 */
export function StartSingleAuctionCard({
  artistAddress,
}: {
  artistAddress: string
}) {
  const { houseAddress } = useResolvedArtistHouse(artistAddress)
  if (!houseAddress) return null
  return (
    <Link prefetch={false} href="/auction/new" className="pnd-tool-action">
      List a single work →
    </Link>
  )
}
