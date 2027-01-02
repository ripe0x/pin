import { rehearsal, tickName } from "./tbd-time.ts"
import { formatEther, parseEther } from "viem"

// The launch flow checks these assumptions against the factory. See contracts/script/env/tbd.env.
export const FEE_BPS = 300n
export const emptyDraft = {
  mountSeed: "", title: "", description: "",
  minimum: "25", price: "0.04", duration: "7", advance: "40", stream: "90",
  ...(rehearsal ? { minimum: "2", price: "0.001", duration: "8", stream: "30" } : {}),
  limit: "", reserve: "", floor: "", wallet: "", royalty: "",
}
export type Fields = typeof emptyDraft
export type Field = keyof Fields
export type Draft = { fields: Fields }
export const draftKey = (address: string) => (rehearsal ? "pnd:tbd:minutes:1:" : "pnd:tbd:draft:1:") + address.toLowerCase()
export const ideaKey = (address: string) => draftKey(address) + ":idea"
export const emptyIdea = { ...emptyDraft, work: "", purpose: "" }
export type IdeaField = "work" | "purpose" | "minimum" | "price"

function ideaDescription(work: string, purpose: string) {
  const sentence = (text: string) => /[.!?…]$/.test(text) ? text : text + "."
  return [work && sentence("I want to make " + work), purpose && sentence("With your support, I could " + purpose)]
    .filter(Boolean).join(" ")
}

// Keep the calculator's two fragments out of the campaign and its onchain data.
export function landingIdea({ minimum, price, work = "", purpose = "" }:
  Pick<Fields, "minimum" | "price"> & { work?: string; purpose?: string }): Partial<Fields> | null {
  const description = ideaDescription(work.trim(), purpose.trim())
  if (!description && minimum === emptyDraft.minimum && price === emptyDraft.price) return null
  return { minimum, price, ...(description && { description }) }
}

export function readIdea(raw: string | null): Partial<Fields> {
  if (!raw) return {}
  const data = JSON.parse(raw)
  const text = (key: string) => typeof data?.[key] === "string" ? data[key].trim() : ""
  const minimum = text("minimum")
  const price = text("price")
  const description = text("description") || ideaDescription(text("work"), text("purpose"))
  return { ...(minimum && { minimum }), ...(price && { price }), ...(description && { description }) }
}

export function conflictsWithDraft(saved: Fields, patch: Partial<Fields>) {
  return (Object.keys(patch) as Field[]).some(field =>
    saved[field] !== emptyDraft[field] && saved[field] !== patch[field])
}

const projectFields = (Object.keys(emptyDraft) as Field[]).filter(key => key !== "mountSeed")

// Every visit generates a layout, even if the artist never touched the form.
// Keep two independent projects separate instead of merging their terms.
export function connectDraft(saved: Draft, guest: Draft | null) {
  const edited = (d: Draft) => projectFields.some(key => d.fields[key] !== emptyDraft[key])
  if (!guest) return { draft: saved, choice: null }
  if (!edited(saved)) return { draft: guest, choice: null }
  if (!edited(guest)) return { draft: saved, choice: null }
  const different = projectFields.some(key => saved.fields[key] !== guest.fields[key])
  return { draft: saved, choice: different ? guest : null }
}

export const eth = (n: bigint) => formatEther(n) + " ETH"

export function readDraft(raw: string | null): Draft {
  const result: Draft = { fields: { ...emptyDraft } }
  if (!raw) return result
  const data = JSON.parse(raw)
  if (!data?.fields || typeof data.fields !== "object" || Array.isArray(data.fields)) throw new Error("Invalid draft")
  for (const k of Object.keys(emptyDraft) as Field[]) {
    if (typeof data.fields[k] === "string") result.fields[k] = data.fields[k]
  }
  // Older campaigns already joined these paragraphs in their published metadata.
  if (typeof data.fields.description !== "string") {
    result.fields.description = [data.fields.work, data.fields.purpose, data.fields.notes]
      .filter(value => typeof value === "string").map(value => value.trim()).filter(Boolean).join("\n\n")
  }
  const seed = result.fields.mountSeed
  if (!/^(0|[1-9]\d{0,9})$/.test(seed) || Number(seed) > 0xffffffff) result.fields.mountSeed = ""
  return result
}

function price(s: string) {
  if (!/^(?:\d{1,7}|\d{0,7}\.\d{1,18})$/.test(s)) return 0n
  return parseEther(s.startsWith(".") ? "0" + s : s)
}

const whole = (v: string) => /^[1-9]\d{0,6}$/.test(v)
export function basisPoints(v: string) {
  if (!/^(?:\d{1,2}|\d{0,2}\.\d{1,2})$/.test(v)) return null
  const [n, fraction = ""] = v.split(".")
  return BigInt(n || 0) * 100n + BigInt(fraction.padEnd(2, "0"))
}

export function calculate(d: Fields) {
  const errors: Partial<Record<Field, string>> = {}
  const unit = price(d.price)
  const floor = d.floor ? price(d.floor) : unit
  if (!whole(d.minimum)) errors.minimum = "Enter a positive whole number."
  if (!unit) errors.price = "Enter a positive ETH amount with up to 18 decimals."
  for (const key of ["duration", "stream"] as const) {
    if (!whole(d[key]) || Number(d[key]) > 36500) errors[key] = "Choose 1 to 36,500 " + tickName + "s."
  }
  for (const key of ["limit", "reserve", "wallet"] as const) {
    if (d[key] && d[key] !== "0" && !whole(d[key])) errors[key] = "Enter a whole number or leave blank."
  }
  if (+d.limit > 0 && +d.limit < +d.minimum) errors.limit = "The limit must cover the minimum."
  if (!floor || floor < unit) errors.floor = "Set a floor at least as high as the early price."
  const royalty = basisPoints(d.royalty || "0")
  if (royalty === null || royalty > 5000n) errors.royalty = "Choose 0% to 50%."
  const advanceBps = basisPoints(d.advance)
  if (advanceBps === null || advanceBps + FEE_BPS >= 10000n) errors.advance = "Choose 0% to 96.99%."
  const count = whole(d.minimum) ? BigInt(d.minimum) : 0n
  // TBD.sol rounds down each component per token before multiplying by sales.
  const fee = unit * FEE_BPS / 10000n
  const advance = errors.advance ? 0n : unit * (advanceBps ?? 0n) / 10000n
  const locked = unit - fee - advance
  return { errors, count, unit, total: unit * count, advance, fee, locked, floor }
}

export type NumericField = Exclude<Field, "mountSeed" | "title" | "description">

// Keep ETH in wei so stepping never rounds a typed price through a JS float.
export function stepNumber(d: Fields, field: NumericField, direction: 1 | -1) {
  const value = d[field]
  const delta = BigInt(direction)
  if (field === "price" || field === "floor") {
    const min = field === "floor" ? price(d.price) || 1n : 1n
    const current = price(value) || (field === "floor" ? min : 0n)
    let step = parseEther("0.01")
    while (current > 0n && step > 1n && (step > current || (step === current && direction < 0))) step /= 10n
    const next = current + delta * step
    if (next >= parseEther("10000000")) return value
    return formatEther(next < min ? min : next)
  }
  if (field === "advance" || field === "royalty") {
    const max = field === "advance" ? 9999n - FEE_BPS : 5000n
    const next = (basisPoints(value) ?? 0n) + delta * 100n
    return String(Number(next < 0n ? 0n : next > max ? max : next) / 100)
  }
  const days = field === "duration" || field === "stream"
  const min = days || field === "minimum" ? 1 : 0
  const max = days ? 36500 : 9999999
  const next = (whole(value) ? Number(value) : 0) + direction
  if (field === "limit" && next < Number(d.minimum)) {
    return direction > 0 && whole(d.minimum) ? d.minimum : ""
  }
  return String(Math.max(min, Math.min(max, next)))
}

// Model a successful sale with no exits or early completion. Like TBD.exitValue,
// round the released amount down per copy before multiplying by supply.
export function payoutAtDay(fields: Fields, day: number) {
  const { total, count, advance, locked, fee } = calculate(fields)
  const duration = Math.max(1, Number(fields.stream))
  const released = locked * BigInt(Math.max(0, Math.min(day, duration))) / BigInt(duration)
  const refund = locked - released
  return { total, artist: (advance + released) * count, remaining: refund * count, refund, fees: fee * count }
}
