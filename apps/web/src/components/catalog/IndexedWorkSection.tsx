"use client"

import type { Address } from "viem"
import type { NormalizedPlan } from "@/lib/import-sources/types"
import { useIsStudioOwner } from "@/components/studio/useIsStudioOwner"
import { ImportPlanner } from "./ImportPlanner"
import { INDEXED_PLATFORM_NAMES } from "@/lib/indexed-platforms"

/**
 * Inline panel on `/studio/[address]/catalog` that pre-seeds the
 * Catalog form with the artist's already-indexed work. Only shown when
 * the connected wallet matches the studio artist (same gate as
 * `AddEntrySection`).
 *
 * The plan is fetched server-side by the page (so the empty-state check
 * doesn't require a client roundtrip) and passed in fully-normalized.
 * If the plan is empty (no indexed work or everything already on
 * Catalog), the parent renders null and this never mounts.
 *
 * Wraps the existing `ImportPlanner` UI 1:1 — same checkbox + per-
 * contract "whole vs specific" mode + multicall signing flow that lives
 * at `/studio/[address]/catalog/import?source=pnd-indexed`. We render
 * it here too so artists don't have to navigate away from the catalog
 * tab to seed their declarations from indexed data.
 */
export function IndexedWorkSection({
  artist,
  plan,
  fetchError,
}: {
  artist: Address
  plan: NormalizedPlan
  fetchError: string | null
}) {
  const isOwner = useIsStudioOwner(artist)
  if (!isOwner) return null
  if (plan.ops.length === 0 && plan.alreadyIndexed.length === 0) return null

  return (
    <details open className="border border-gray-200 rounded-md p-4 bg-gray-50/50">
      <summary className="cursor-pointer text-sm font-semibold">
        Choose works to add to your public Catalog
      </summary>
      <div className="my-3 text-xs text-gray-500">
        <span className="relative inline-block group">
          <span
            tabIndex={0}
            aria-describedby="pnd-sources-tooltip"
            className="underline decoration-dotted decoration-gray-400 underline-offset-2 cursor-help focus:outline-none"
          >
            PND&rsquo;s sources
          </span>
          <span
            id="pnd-sources-tooltip"
            role="tooltip"
            className="pointer-events-none absolute left-0 top-full z-10 mt-1.5 whitespace-nowrap rounded-md bg-fg px-2.5 py-1.5 text-[11px] font-medium text-bg shadow-md opacity-0 transition-opacity duration-100 group-hover:opacity-100 group-focus-within:opacity-100"
          >
            Indexed: {INDEXED_PLATFORM_NAMES.join(", ")}
          </span>
        </span>
      </div>
      <ImportPlanner
        artistAddress={artist}
        sourceName="Your indexed work"
        sourceUrl={`/artist/${artist.toLowerCase()}`}
        plan={plan}
        fetchError={fetchError}
        embedded
      />
    </details>
  )
}
