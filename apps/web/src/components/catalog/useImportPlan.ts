"use client"

import { keepPreviousData, useQuery } from "@tanstack/react-query"
import type { Address } from "viem"
import { loadImportPlan } from "@/lib/import-sources/load-plan"
import { useIsStudioOwner } from "@/components/studio/useIsStudioOwner"

/**
 * Load the import plan once the connected wallet owns this studio.
 * `recordKey` changes when the artist's catalog does, so a confirmed write
 * reloads the plan. The old one stays on screen meanwhile.
 */
export function useImportPlan(artist: Address, sourceId: string, recordKey: string) {
  const isOwner = useIsStudioOwner(artist)
  return useQuery({
    queryKey: ["import-plan", artist, sourceId, recordKey],
    queryFn: () => loadImportPlan(artist, sourceId),
    enabled: isOwner,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    // Plans hold bigint token IDs, which JSON-based comparison rejects.
    structuralSharing: false,
  })
}
