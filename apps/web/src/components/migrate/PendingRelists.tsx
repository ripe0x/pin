"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { formatEther, type Address } from "viem"
import { useAccount, useConfig } from "wagmi"
import { ApprovalNotice } from "@/components/auction/ApprovalNotice"
import { useResolvedArtistHouse } from "@/components/auction/useResolvedArtistHouse"
import { formatWriteError } from "@/components/tx/tx-ui"
import { approveHouse, createAuctions } from "@/lib/house-writes"
import {
  announceMoves,
  clearMoves,
  groupMoves,
  moveKey,
  onMovesAnnounced,
} from "@/lib/pending-moves"
import { resolveListingMetadata, type SellerListingMeta } from "@/lib/seller-listings"
import { RowThumb } from "./RowThumb"
import { useUnlistedMoves } from "./useUnlistedMoves"

/**
 * Works whose old listing was canceled and whose new one never landed.
 * Renders nothing unless the chain confirms there is something to finish.
 */
export function PendingRelists({ artistAddress }: { artistAddress: string }) {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return mounted ? <Inner artistAddress={artistAddress} /> : null
}

function Inner({ artistAddress }: { artistAddress: string }) {
  const router = useRouter()
  const config = useConfig()
  const { address } = useAccount()
  const { houseAddress, version, refetch } = useResolvedArtistHouse(artistAddress)

  const moves = useUnlistedMoves(artistAddress)
  const [meta, setMeta] = useState<Record<string, SellerListingMeta>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(
    // The run that just ended may have deployed the house.
    () => onMovesAnnounced(() => refetch()),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch changes every render
    [],
  )

  useEffect(() => {
    let stale = false
    void resolveListingMetadata(
      moves.map((m) => ({ id: moveKey(m), nftContract: m.contract, tokenId: m.tokenId })),
      { onItem: (id, item) => !stale && setMeta((prev) => ({ ...prev, [id]: item })) },
    )
    return () => {
      stale = true
    }
  }, [moves])

  if (!address || !houseAddress || !version || moves.length === 0) return null

  async function list() {
    setBusy(true)
    setError(null)
    try {
      for (const group of groupMoves(moves)) {
        await approveHouse(config, {
          owner: address as Address,
          contract: group.contract,
          house: houseAddress as Address,
        })
        await createAuctions(config, {
          house: houseAddress as Address,
          version: version as 1 | 2,
          contract: group.contract,
          tokenIds: group.moves.map((m) => m.tokenId),
          reserveWei: group.reserveWei,
          durationSec: group.durationSec,
        })
        clearMoves(artistAddress, group.moves)
      }
      router.refresh()
    } catch (err) {
      setError(formatWriteError(err, "Listing"))
    }
    announceMoves()
    setBusy(false)
  }

  const one = moves.length === 1
  return (
    <section
      className="space-y-4 rounded-lg border border-amber-200 bg-amber-50 p-5 text-amber-900"
      aria-labelledby="pending-relists"
    >
      <div>
        <h2 id="pending-relists" className="text-base font-semibold">
          {one ? "1 work still needs listing" : `${moves.length} works still need listing`}
        </h2>
        <p className="mt-1 text-sm">
          {one
            ? "Its old listing was canceled, but the new one wasn’t created. The work is in your wallet."
            : "Their old listings were canceled, but the new ones weren’t created. The works are in your wallet."}
        </p>
      </div>
      <ul className="space-y-3 text-sm">
        {moves.map((m) => {
          const item = meta[moveKey(m)]
          return (
            <li key={moveKey(m)} className="flex items-center gap-3">
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded bg-gray-100">
                {item?.imageUrl && <RowThumb url={item.imageUrl} alt="" />}
              </div>
              <div className="min-w-0">
                <Link prefetch={false} className="font-medium hover:underline" href={`/${m.contract}/${m.tokenId}`}>
                  {item?.displayName ?? `#${m.tokenId}`}
                </Link>
                <p>{formatEther(BigInt(m.reserveWei))} ETH reserve</p>
              </div>
            </li>
          )
        })}
      </ul>
      <ApprovalNotice multiple />
      <div className="flex flex-wrap items-center gap-4">
        <button type="button" className="pnd-tool-action" disabled={busy} onClick={() => void list()}>
          {busy ? "Listing…" : one ? "List it now" : `List ${moves.length} works now`}
        </button>
        <button
          type="button"
          className="text-sm underline disabled:opacity-40"
          disabled={busy}
          onClick={() => {
            clearMoves(artistAddress, moves)
            announceMoves()
          }}
        >
          Leave unlisted
        </button>
      </div>
      {error && <p role="alert" className="text-sm break-words">{error}</p>}
    </section>
  )
}
