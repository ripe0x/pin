"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useAccount, usePublicClient } from "wagmi"
import { PREFERRED_CHAIN } from "@/components/tx/tx-ui"
import {
  clearMoves,
  moveStatus,
  onMovesAnnounced,
  readMoves,
  type PendingMove,
} from "@/lib/pending-moves"

/** Saved moves the chain confirms are canceled, unlisted and still held. */
export function useUnlistedMoves(artistAddress: string) {
  const client = usePublicClient({ chainId: PREFERRED_CHAIN.id })
  const { address } = useAccount()
  const isOwner = address?.toLowerCase() === artistAddress.toLowerCase()
  const [moves, setMoves] = useState<PendingMove[]>([])
  const run = useRef(0)

  const check = useCallback(async () => {
    const current = ++run.current
    const saved = client && isOwner ? readMoves(artistAddress) : []
    const statuses = await Promise.all(saved.map((m) => moveStatus(client!, artistAddress, m)))
    if (run.current !== current) return
    clearMoves(artistAddress, saved.filter((_, i) => statuses[i] === "settled"))
    setMoves(saved.filter((_, i) => statuses[i] === "unlisted"))
  }, [client, isOwner, artistAddress])

  useEffect(() => {
    void check()
    return onMovesAnnounced(() => void check())
  }, [check])

  return moves
}
