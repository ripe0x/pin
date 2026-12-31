"use client"

/**
 * Entry point for the Collection Settings studio tool: pick a collection, then
 * manage its owner/admin levers (renderer, permanence locks, supply, royalty,
 * cover, minters, creators). The "your collections" list is the indexed
 * SurfaceCreated table (owner-filtered SELECT, from the server page); the
 * paste-an-address input carries collections the indexer doesn't have
 * (fork/sepolia, indexing lag, post-deploy transfer).
 */

import Link from "next/link"
import { useRouter } from "next/navigation"
import { MintGatePanel } from "../mint-gate/MintGatePanel"
import { SaleSettingsPanel } from "../sale/SaleSettingsPanel"
import { useState } from "react"
import { isAddress } from "viem"
import type { IndexedCollectionRow } from "@/lib/indexer-queries"
import { shortAddress } from "@/lib/collection"
import { BTN, ERROR, HELP, INPUT, LABEL } from "@/components/studio/create/wizard-ui"
import { useQuery } from "@tanstack/react-query"
import { CollectionSettingsPanel, fetchSettings } from "./CollectionSettingsPanel"

export function CollectionSettingsTool({
  initialSection = "Contract",
  createHref,
  owned = [],
  initialCollection = null,
}: {
  initialSection?: "Contract" | "Sale" | "Mint access"
  createHref?: string
  /** Null when the lookup failed, which is not the same as owning none. */
  owned: IndexedCollectionRow[] | null
  /** Preselects a collection (e.g. `?collection=0x...` from the create
   *  wizard's done screen) instead of showing the picker. */
  initialCollection?: `0x${string}` | null
}) {
  const router = useRouter()
  const [section, setSection] = useState(initialSection)
  const [input, setInput] = useState("")
  const [collection, setCollection] = useState<`0x${string}` | null>(initialCollection)

  const settings = useQuery({
    queryKey: ["studio-collection-settings", collection?.toLowerCase()],
    enabled: !!collection,
    queryFn: () => fetchSettings(collection!),
    refetchOnWindowFocus: false,
  })

  const trimmed = input.trim()
  const valid = isAddress(trimmed)

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="pnd-tool-heading">{collection ? owned?.find(c => c.collection.toLowerCase() === collection.toLowerCase())?.name || "Collection" : "Collections"}</h2>
        {!collection && createHref && <Link href={createHref} className="underline">Create with a deployed renderer →</Link>}
      </header>

      {!collection ? (
        <div className="space-y-5">
          {!owned ? (
            <p>Couldn’t load your collections. <button type="button" className="underline" onClick={() => router.refresh()}>Try again</button></p>
          ) : owned.length === 0 ? (
            <p>No collections found for this wallet.</p>
          ) : (
            <div className="space-y-2">
              <p className={LABEL}>Your collections</p>
              <ul className="divide-y divide-gray-200 rounded-md border border-gray-200">
                {owned.map((c) => (
                  <li key={c.collection}>
                    <button
                      type="button"
                      onClick={() => setCollection(c.collection as `0x${string}`)}
                      className="flex w-full items-baseline justify-between gap-4 px-3 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-gray-900"
                    >
                      <span className="truncate text-sm">
                        {c.name || shortAddress(c.collection)}
                        {c.symbol ? (
                          <span className="ml-2 text-[11px] font-mono uppercase tracking-wider text-gray-400">
                            {c.symbol}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 text-[11px] font-mono text-gray-400">
                        {shortAddress(c.collection)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="space-y-2">
            <label className="block">
              <span className={LABEL}>Open by contract address</span>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="0x…"
                spellCheck={false}
                className={INPUT}
              />
            </label>
            {trimmed.length > 0 && !valid && <p className={ERROR}>Not a valid address.</p>}
            <button
              type="button"
              onClick={() => valid && setCollection(trimmed as `0x${string}`)}
              disabled={!valid}
              className={BTN}
            >
              Open
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-[11px] font-mono text-gray-500 break-all">{collection}</p>
            <div className="flex items-center gap-3 shrink-0">
              <a
                href={`/collections/${collection}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-mono uppercase tracking-wider text-gray-400 hover:text-fg underline"
              >
                View mint page ↗
              </a>
              <button
                type="button"
                onClick={() => setCollection(null)}
                className="text-[11px] font-mono uppercase tracking-wider text-gray-400 hover:text-fg underline"
              >
                Change collection
              </button>
            </div>
          </div>
          {settings.isPending || settings.isFetching ? (
            <p role="status">Loading settings…</p>
          ) : settings.data === "primitiveV2" ? (
            <p className={HELP}>
              Studio settings are unavailable for Surface V2.{" "}
              <Link href="/docs/surface/guides/surface-v2" className="underline">Surface V2 guide</Link>
            </p>
          ) : !settings.data ? (
            <p className={ERROR}>
              Couldn’t load collection settings.{" "}
              <button type="button" className="underline" onClick={() => void settings.refetch()}>Try again</button>
            </p>
          ) : (
            <>
              <div className="flex flex-wrap gap-5" role="group" aria-label="Manage collection">
                {(["Contract", "Sale", "Mint access"] as const).map(label => (
                  <button key={label} type="button" aria-pressed={section === label}
                    className="py-2 aria-pressed:underline underline-offset-8" onClick={() => setSection(label)}>
                    {label}
                  </button>
                ))}
              </div>
              {section === "Contract" && (
                <CollectionSettingsPanel key={collection} collection={collection}
                  s={settings.data} refetch={() => void settings.refetch()} />
              )}
              {section === "Sale" && <SaleSettingsPanel key={collection} collection={collection} />}
              {section === "Mint access" && <MintGatePanel key={collection} collection={collection} />}
            </>
          )}
        </div>
      )}
    </div>
  )
}
