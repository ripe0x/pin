"use client"

import { Suspense, useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { useAccount } from "wagmi"
import { ToolHeader, ToolPage } from "@/components/artist-page/ToolPage"
import { WalletButton } from "@/components/WalletButton"
import type { DiscoveredToken } from "@/lib/onchain-discovery"
import { createProvider, type PinStatus, type PinningProvider } from "@/lib/pinning"
import { PinningSetup } from "@/components/preserve/PinningSetup"
import { PreserveGrid } from "@/components/preserve/PreserveGrid"
import { filesFor, pinCounts } from "@/components/preserve/pin-state"

const addressPattern = /^0x[a-fA-F0-9]{40}$/
const namePattern = /^[^\s/%\\?#]+\.[^\s/%\\?#]+$/
const isArtist = (value: string) => addressPattern.test(value) || namePattern.test(value)

export default function PreservePage() {
  return (
    <ToolPage>
      <ToolHeader title="Preserve Foundation work">
        <p>Find IPFS files for an artist’s Foundation works and pin a copy with your provider.</p>
      </ToolHeader>
      <Suspense fallback={<p>Loading…</p>}>
        <Lookup />
      </Suspense>
    </ToolPage>
  )
}

function Lookup() {
  const { address } = useAccount()
  const requested = useSearchParams().get("address") ?? ""
  const [input, setInput] = useState<string>()
  const target = input ?? (isArtist(requested) ? requested : address ?? "")
  const [result, setResult] = useState<{ artist: string; tokens: DiscoveredToken[] }>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  async function discover() {
    const artist = target.trim()
    if (!isArtist(artist)) {
      setError("Enter an ENS name or Ethereum address.")
      return
    }
    setLoading(true)
    setError("")
    try {
      const res = await fetch(`/api/artist/${encodeURIComponent(artist)}/preserve-tokens`, { cache: "no-store" })
      if (res.status === 404) {
        setError(`${artist} doesn’t point to an Ethereum address.`)
        return
      }
      if (!res.ok) throw Error()
      const { address: resolved, tokens } = await res.json()
      setResult({ artist: resolved, tokens })
    } catch {
      setError("Couldn’t load Foundation works. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  if (result) return <Files {...result} reset={() => setResult(undefined)} />

  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void discover() }}>
      <label className="block">
        Artist’s ENS name or address
        <input
          className="pnd-tool-field w-full mt-2"
          placeholder="artist.eth or 0x…"
          value={target}
          autoComplete="off"
          disabled={loading}
          onChange={(e) => { setInput(e.target.value); setError("") }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap gap-4 items-center">
        <button className="pnd-tool-action" disabled={loading || !target.trim()}>
          {loading ? "Finding work…" : "Find Foundation works"}
        </button>
        {address && address !== target && (
          <button type="button" disabled={loading} onClick={() => setInput(address)}>
            Use connected wallet
          </button>
        )}
      </div>
      {!address && !target && <WalletButton className="pnd-tool-action" />}
    </form>
  )
}

function Files({ artist, tokens, reset }: {
  artist: string
  tokens: DiscoveredToken[]
  reset: () => void
}) {
  const [provider, setProvider] = useState<PinningProvider>()
  const [checkFailed, setCheckFailed] = useState(false)
  const [statuses, setStatuses] = useState(new Map<string, PinStatus>())
  const [busy, setBusy] = useState<"checking" | "pinning">()
  const [error, setError] = useState("")
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  const cids = useMemo(() => Array.from(new Set(tokens.flatMap(filesFor)
    .map(file => file.cid).filter((cid): cid is string => !!cid))), [tokens])
  const counts = pinCounts(cids, statuses)

  async function check(pinner: PinningProvider) {
    setBusy("checking")
    setError("")
    try {
      const next = new Map<string, PinStatus>()
      if (pinner.checkManyPins) {
        setStatuses(await pinner.checkManyPins(cids))
      } else {
        for (const cid of cids) {
          if (!active.current) return
          next.set(cid, await pinner.checkPin(cid))
        }
        setStatuses(next)
      }
      setCheckFailed(false)
    } catch {
      setCheckFailed(true)
      setError("Couldn’t refresh pin status. Previous results may be out of date. Check that your key allows reading pins.")
    } finally {
      setBusy(undefined)
    }
  }

  async function pin(roots: string[]) {
    if (!provider || busy || checkFailed) return
    setBusy("pinning")
    setError("")
    const next = new Map(statuses)
    try {
      for (const cid of roots) {
        await new Promise(resolve => setTimeout(resolve, 350))
        if (!active.current) return
        next.set(cid, "pinning")
        setStatuses(new Map(next))
        try {
          const result = await provider.pinByCid(cid)
          // A duplicate request may be accepted before the pin is complete.
          next.set(cid, result.status === "pinned" ? await provider.checkPin(cid) : result.status)
        } catch (err) {
          next.set(cid, "failed")
          const message = err instanceof Error ? err.message : ""
          const stop = /API key|invalid|permission|limit|quota/i.test(message)
          setError(stop
            ? "Pinning stopped. Check your key, permissions and provider limits."
            : "A request failed. Check the provider and retry the affected pin.")
          if (stop) break
        } finally {
          setStatuses(new Map(next))
        }
      }
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center flex-wrap gap-3 text-sm">
        <span className="font-mono break-all">{artist}</span>
        <button className="underline" disabled={!!busy} onClick={reset}>Change address</button>
      </div>
      {tokens.length > 0 && (
        <p>
          {tokens.length} {tokens.length === 1 ? "work" : "works"} · {cids.length} unique IPFS {cids.length === 1 ? "root" : "roots"}.
          {" "}Pinning a directory includes all its files. External resources inside a work may still depend on other services.
        </p>
      )}
      {cids.length > 0 && (provider ? (
        <div className="space-y-3">
          <p role="status">
            {provider.name} · {counts.pinned} confirmed · {counts.queued} queued · {counts.pinning} in progress · {counts.failed} failed · {counts.unknown} unconfirmed
          </p>
          {error && <p role="alert">{error}</p>}
          {busy ? <p>{busy === "checking" ? "Checking pins…" : "Sending pin requests…"}</p> : (
            <div className="flex flex-wrap items-center gap-4">
              {!checkFailed && counts.unknown > 0 && (
                <button className="pnd-tool-action" onClick={() => pin(cids.filter(cid => (statuses.get(cid) ?? "unknown") === "unknown"))}>
                  Request {counts.unknown} {counts.unknown === 1 ? "pin" : "pins"}
                </button>
              )}
              {!checkFailed && counts.failed > 0 && (
                <button className="underline" onClick={() => pin(cids.filter(cid => statuses.get(cid) === "failed"))}>
                  Retry failed pins
                </button>
              )}
              <button className="underline" onClick={() => check(provider)}>Check status</button>
              <button className="underline" onClick={() => {
                setProvider(undefined)
                setStatuses(new Map())
                setError("")
              }}>Change provider or key</button>
            </div>
          )}
        </div>
      ) : (
        <PinningSetup onReady={(type, key) => {
          const pinner = createProvider(type, key)
          setProvider(pinner)
          void check(pinner)
        }} />
      ))}
      <PreserveGrid tokens={tokens} statuses={statuses} onPin={provider && !busy && !checkFailed ? cid => pin([cid]) : undefined} />
    </div>
  )
}
