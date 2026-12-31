"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Provenance, type ProvenanceEntry } from "@/components/Provenance"
import s from "@/components/discovery/pages.module.css"

type State = "idle" | "loading" | "failed" | ProvenanceEntry[]

/** Loads a token's history the first time its `<details>` panel is opened. */
export function HistoryLookup({ contract, tokenId }: { contract: string; tokenId: string }) {
  const [state, setState] = useState<State>("idle")
  const ref = useRef<HTMLDivElement>(null)
  const started = useRef(false)

  const load = useCallback(async () => {
    started.current = true
    setState("loading")
    try {
      const res = await fetch(`/api/history/${contract}/${tokenId}`)
      if (!res.ok) throw new Error(String(res.status))
      const { entries } = await res.json() as { entries: (Omit<ProvenanceEntry, "amount" | "priceWei"> & { amount?: string; priceWei?: string })[] }
      setState(entries.map(({ amount, priceWei, ...entry }) => ({
        ...entry,
        ...(amount && { amount: BigInt(amount) }),
        ...(priceWei && { priceWei: BigInt(priceWei) }),
      })))
    } catch {
      setState("failed")
    }
  }, [contract, tokenId])

  useEffect(() => {
    const panel = ref.current?.closest("details")
    if (!panel) return
    // The panel may already be open when this streams in.
    const open = () => { if (panel.open && !started.current) void load() }
    open()
    panel.addEventListener("toggle", open)
    return () => panel.removeEventListener("toggle", open)
  }, [load])

  return (
    <div ref={ref} aria-live="polite">
      {(state === "idle" || state === "loading") && <p className={s.row}>Loading history…</p>}
      {state === "failed" && (
        <p className={s.row}>
          <span>History didn’t load.</span>
          <button type="button" onClick={() => void load()}>Try again</button>
        </p>
      )}
      {Array.isArray(state) && (state.length
        ? <div className={s.legacy}><Provenance entries={state} /></div>
        : <p className={s.row}>No transfers found.</p>)}
    </div>
  )
}
