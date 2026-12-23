"use client"

import type { Address } from "viem"
import type { ExistingRecord } from "./AddEntryForm"
import { AddEntrySection } from "./AddEntrySection"
import { IndexedWorkSection } from "./IndexedWorkSection"
import { PlanStatus } from "./PlanStatus"
import { useImportPlan } from "./useImportPlan"

/** Pre-fill from indexed work, or the manual form when there is none. */
export function AddToCatalog({ artist, existing, recordKey }: {
  artist: Address
  existing: ExistingRecord
  recordKey: string
}) {
  const { data, isError, refetch } = useImportPlan(artist, "pnd-indexed", recordKey)
  const failed = isError || !!data?.fetchError
  const present = !!data && (data.plan.ops.length > 0 || data.plan.alreadyIndexed.length > 0)
  return (
    <>
      {(!data || failed) && <PlanStatus failed={failed} retry={() => void refetch()} />}
      {present && <IndexedWorkSection artist={artist} plan={data.plan} fetchError={data.fetchError} />}
      {/* A failed lookup must not take away the manual form. */}
      {(data || failed) && <AddEntrySection artist={artist} prefillPanelPresent={present} existing={existing} />}
    </>
  )
}
