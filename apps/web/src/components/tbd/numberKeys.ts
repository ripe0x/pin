import type { KeyboardEvent } from "react"
import { stepNumber, type Fields, type NumericField } from "@/lib/tbd-draft"

export function numberKeys(event: KeyboardEvent<HTMLInputElement>, fields: Fields, field: NumericField, update: (value: string) => void) {
  if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
  event.preventDefault()
  update(stepNumber(fields, field, event.key === "ArrowUp" ? 1 : -1))
}
