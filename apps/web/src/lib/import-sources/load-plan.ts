"use server"

import type { Address } from "viem"
import { getCachedCatalog } from "@/lib/catalog-cache"
import { getImportSource, listImportSourcesForArtist } from "."
import { normalize } from "./normalize"
import type { NormalizedPlan } from "./types"

/**
 * Build an artist's import plan. A server action rather than page props: a
 * plan lists every indexed work, and only the connected owner sees it, so
 * page HTML must not carry it. The data itself is public.
 */
export async function loadImportPlan(
  artist: string,
  sourceId: string,
): Promise<{ plan: NormalizedPlan; fetchError: string | null }> {
  if (typeof artist !== "string" || !/^0x[a-f0-9]{40}$/i.test(artist)) throw new Error("Invalid address")
  const address = artist.toLowerCase() as Address
  const source = getImportSource(address, String(sourceId)) ?? listImportSourcesForArtist(address)[0]
  const record = await getCachedCatalog(address)
  let fetchError: string | null = null
  const fetched = await source.fetchWorks().catch((error: unknown) => {
    console.error("Import source failed", source.id, error)
    fetchError = "Could not load this list of works. Try again shortly."
    return { works: [], skipped: [] }
  })
  return { plan: normalize(fetched.works, record, fetched.skipped), fetchError }
}
