"use client"

/**
 * One collection's mint gate: current state (read-only, via the cached
 * allowlist API) + the allowlist editor + the onchain activation queue.
 * No client-side chain reads live here — only the write transactions in
 * ActivationQueue and their receipts.
 */

import { useCallback, useEffect, useState } from "react"
import { shortAddress } from "@/lib/collection"
import { AllowlistEditor } from "./AllowlistEditor"
import { ActivationQueue } from "./ActivationQueue"
import { deriveGate, fetchGateState, ZERO_ROOT, type DerivedGate, type GateApiState } from "./gate-api"

function GateStatusCard({ loading, derived }: { loading: boolean; derived: DerivedGate | null }) {
  if (loading) {
    return <p className="text-[11px] font-mono text-gray-400">Reading current gate state…</p>
  }
  if (!derived) {
    return (
      <p className="text-[11px] font-mono text-gray-400">
        Could not read this collection&apos;s gate state. Check the address and try again.
      </p>
    )
  }
  return (
    <div className="rounded border border-gray-200 bg-surface-muted/40 px-3 py-2.5 space-y-1.5">
      <p className="text-[11px] font-mono uppercase tracking-wider text-gray-400">Current gate state</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[11px] font-mono text-gray-600">
        <dt className="text-gray-400">Minter</dt>
        <dd>{derived.minter ? shortAddress(derived.minter) : "None on record"}</dd>
        <dt className="text-gray-400">Active root</dt>
        <dd>{derived.root === ZERO_ROOT ? "None" : `${derived.root.slice(0, 10)}…${derived.root.slice(-6)}`}</dd>
        <dt className="text-gray-400">Per-wallet cap</dt>
        <dd>{derived.cap === "0" ? "No limit" : derived.cap}</dd>
        <dt className="text-gray-400">Active list</dt>
        <dd>{derived.count === null ? "None" : `${derived.count} address${derived.count === 1 ? "" : "es"}`}</dd>
      </dl>
    </div>
  )
}

export function MintGatePanel({ collection }: { collection: `0x${string}` }) {
  const [state, setState] = useState<GateApiState | "primitiveV2" | null | undefined>(undefined)
  // Keep the editor mounted across receipt refreshes so the draft survives.
  const [legacyCollection, setLegacyCollection] = useState<string | null>(null)
  const [publishedRoot, setPublishedRoot] = useState<`0x${string}` | null>(null)

  const [previous, setPrevious] = useState<DerivedGate | null>(null)
  const refreshing = previous !== null
  const refetch = useCallback(() => {
    setState(undefined)
    void fetchGateState(collection).then((next) => {
      if (next && next !== "primitiveV2") setLegacyCollection(collection)
      if (next && next !== "primitiveV2") {
        const current = deriveGate(next)
        setPrevious(old => old && old.root === current?.root && old.cap === current.cap ? old : null)
      }
      setState(next)
    })
  }, [collection])

  useEffect(() => {
    refetch()
  }, [refetch])

  // A confirmed transaction can precede the cached gate read.
  useEffect(() => {
    if (!refreshing) return
    const timer = setTimeout(() => {
      refetch()
      setPrevious(null)
    }, 20_000)
    return () => clearTimeout(timer)
  }, [refreshing, refetch])

  if (state === "primitiveV2") {
    return <p className="text-sm text-gray-500">This mint gate tool does not support Surface V2.</p>
  }
  const loading = state === undefined
  if (legacyCollection !== collection) return <GateStatusCard loading={loading} derived={null} />
  const derived = loading ? null : deriveGate(state)

  return (
    <div className="space-y-6">
      <GateStatusCard loading={loading} derived={derived} />

      <AllowlistEditor collection={collection} onEdit={() => setPublishedRoot(null)} onPublished={setPublishedRoot} />

      {refreshing && <p role="status">Confirmed. Settings can take 20 seconds to update.</p>}
      <ActivationQueue derived={derived} publishedRoot={publishedRoot} refreshing={refreshing}
        onConfirmed={() => { setPrevious(derived); refetch() }} />
    </div>
  )
}
