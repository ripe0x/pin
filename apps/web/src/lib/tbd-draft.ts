import { formatEther, parseEther } from "viem"

// Editable proposal only. Launch assumptions mirror contracts/script/env/tbd.env.
// A future transaction flow must read the factory terms before asking for a signature.
export const FEE_BPS = 300n
export const EXIT_GRACE_DAYS = 3
export const MAX_WORKS = 4
export const emptyDraft = {
  title: "", work: "", purpose: "", notes: "",
  minimum: "25", price: "0.04", duration: "7", advance: "40", stream: "90",
  limit: "", reserve: "", floor: "", wallet: "", royalty: "",
}
export type Fields = typeof emptyDraft
export type Field = keyof Fields
export type Work = {
  contract: string
  tokenId: string
  title: string
  imageUrl: string
  surface: boolean
}
export type Draft = { fields: Fields; works: Work[] }
export const workKey = (w: Work) => w.contract.toLowerCase() + ":" + w.tokenId
export const draftKey = (address: string) => "pnd:tbd:draft:1:" + address.toLowerCase()
export const ideaKey = (address: string) => draftKey(address) + ":idea"
export const ideaFields = ["work", "purpose", "minimum", "price"] as const
export const eth = (n: bigint) => formatEther(n) + " ETH"

export function readDraft(raw: string | null): Draft {
  const result: Draft = { fields: { ...emptyDraft }, works: [] }
  if (!raw) return result
  const data = JSON.parse(raw)
  if (!data?.fields || !Array.isArray(data.works)) throw new Error("Invalid draft")
  for (const k of Object.keys(emptyDraft) as Field[]) {
    if (typeof data.fields[k] === "string") result.fields[k] = data.fields[k]
  }
  for (const w of data.works) {
    if (!w || !/^0x[0-9a-f]{40}$/i.test(w.contract) || !/^\d+$/.test(w.tokenId)
      || typeof w.title !== "string" || typeof w.imageUrl !== "string") continue
    if (!result.works.some(item => workKey(item) === workKey(w))) result.works.push(w)
    if (result.works.length === MAX_WORKS) break
  }
  return result
}

export function toggleWork(works: Work[], work: Work) {
  const rest = works.filter(item => workKey(item) !== workKey(work))
  if (rest.length !== works.length) return rest
  return works.length < MAX_WORKS ? [...works, work] : works
}

function price(s: string) {
  if (!/^(?:\d{1,7}|\d{0,7}\.\d{1,18})$/.test(s)) return 0n
  return parseEther(s.startsWith(".") ? "0" + s : s)
}

const whole = (v: string) => /^[1-9]\d{0,6}$/.test(v)
function basisPoints(v: string) {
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
    if (!whole(d[key]) || Number(d[key]) > 36500) errors[key] = "Choose 1 to 36,500 days."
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
