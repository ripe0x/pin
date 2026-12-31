"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { formatEther, type Address } from "viem"
import { useAccount, useConfig, usePublicClient } from "wagmi"
import { ApprovalNotice } from "@/components/auction/ApprovalNotice"
import { useResolvedArtistHouse } from "@/components/auction/useResolvedArtistHouse"
import { PREFERRED_CHAIN, formatWriteError } from "@/components/tx/tx-ui"
import { approveHouse, createAuctions } from "@/lib/house-writes"
import {
  clearMoves,
  groupMoves,
  moveKey,
  moveStatus,
  onMovesAnnounced,
  readMoves,
  type PendingMove,
} from "@/lib/pending-moves"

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
  const client = usePublicClient({ chainId: PREFERRED_CHAIN.id })
  const { address } = useAccount()
  const isOwner = address?.toLowerCase() === artistAddress.toLowerCase()
  const { houseAddress, version, refetch } = useResolvedArtistHouse(artistAddress)

  const [moves, setMoves] = useState<PendingMove[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = useRef(0)

  const check = useCallback(async () => {
    if (!client || !isOwner) return
    const current = ++run.current
    const saved = readMoves(artistAddress)
    const statuses = await Promise.all(saved.map((m) => moveStatus(client, artistAddress, m)))
    if (run.current !== current) return
    clearMoves(artistAddress, saved.filter((_, i) => statuses[i] === "settled"))
    setMoves(saved.filter((_, i) => statuses[i] === "unlisted"))
  }, [client, isOwner, artistAddress])

  useEffect(() => {
    void check()
    return onMovesAnnounced(() => {
      // The run that just ended may have deployed the house.
      refetch()
      void check()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch changes every render
  }, [check])

  if (!isOwner || !address || !houseAddress || !version || moves.length === 0) return null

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
    await check()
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
      <ul className="space-y-1 text-sm">
        {moves.map((m) => (
          <li key={moveKey(m)}>
            <Link prefetch={false} className="underline" href={`/${m.contract}/${m.tokenId}`}>
              {m.contract.slice(0, 6)}…{m.contract.slice(-4)} #{m.tokenId}
            </Link>{" "}
            · {formatEther(BigInt(m.reserveWei))} ETH reserve
          </li>
        ))}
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
            setMoves([])
          }}
        >
          Leave unlisted
        </button>
      </div>
      {error && <p role="alert" className="text-sm break-words">{error}</p>}
    </section>
  )
}
