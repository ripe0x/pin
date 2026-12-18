"use client"

import { Icon } from "@/components/artist-page/PageChrome"

/** Public facts about one work as a JSON file. Nothing here grants any right over the token. */
export function WorkRecord({ record, className }: { record: Record<string, unknown>; className: string }) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        const data = { ...record, exportedFrom: location.href, exportedAt: new Date().toISOString() }
        const a = document.createElement("a")
        a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" }))
        a.download = `${String(record.contract).slice(0, 10)}-${record.tokenId}.json`
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 30_000)
      }}
    >
      Download work record <Icon name="download" />
    </button>
  )
}
