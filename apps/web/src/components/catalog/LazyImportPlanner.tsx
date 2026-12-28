"use client"

import type { Address } from "viem"
import { ImportPlanner } from "./ImportPlanner"
import { PlanStatus } from "./PlanStatus"
import { useImportPlan } from "./useImportPlan"

/** The full-page planner, with its plan loaded after the owner connects. */
export function LazyImportPlanner({ artist, sourceId, sourceName, sourceUrl, recordKey }: {
  artist: Address
  sourceId: string
  sourceName: string
  sourceUrl: string
  recordKey: string
}) {
  const { data, isError, refetch } = useImportPlan(artist, sourceId, recordKey)
  if (!data) return <PlanStatus failed={isError} retry={() => void refetch()} />
  return (
    <ImportPlanner
      key={sourceId}
      artistAddress={artist}
      sourceName={sourceName}
      sourceUrl={sourceUrl}
      plan={data.plan}
      fetchError={data.fetchError}
    />
  )
}
