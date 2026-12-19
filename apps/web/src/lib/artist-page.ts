import { arweaveToHttp, ipfsToHttp } from "@pin/shared"
import { formatEther } from "viem"
import type { GalleryItem } from "./artist-queries"
import { isVideoUrl } from "./media-url"

export type PageWork = {
  thumbnailKey?: string
  id: string
  title: string
  img: string
  text: string
  url: string
  visible: boolean
  programUrl?: string
  program?: string
  video?: string
  auction?: { label: string; value: string }
}
export type ArtistPage = {
  address: string
  name: string
  statement: string
  url: string
  extra: string
  label: string
  sales: boolean
  tone: "ink" | "paper" | "white"
  layout: "solo" | "index"
  items: PageWork[]
}
export type Selection = Omit<ArtistPage, "address" | "items"> & {
  items: { id: string; text: string }[]
}

export const limit = 24
export const emptyPage = (address = "", name = ""): ArtistPage => ({
  address,
  name,
  statement: "",
  url: "",
  extra: "",
  label: "",
  sales: !!address,
  tone: "ink",
  layout: "solo",
  items: [],
})
export const tokenKey = (w: { contract: string; tokenId: string }) =>
  `${w.contract.toLowerCase()}:${w.tokenId}`
export const selected = (page: ArtistPage) => page.items.filter((w) => w.visible)

export function httpsLink(value: string) {
  if (!/^https:\/\//i.test(value) || /[\s<>"\\]/.test(value) || value.length > 350) return ""
  try {
    const url = new URL(value)
    return url.username || url.password || !url.hostname ? "" : url.href
  } catch {
    return ""
  }
}

function mediaUrl(raw: string) {
  if (raw.startsWith("https://placehold.co/")) return ""
  if (/^data:image\/(?:webp|png|jpeg|gif|avif|svg\+xml)[;,]/i.test(raw)) return raw
  if (/^\/(?!\/)/.test(raw)) return raw
  const url = raw.startsWith("ar://") ? arweaveToHttp(raw) : ipfsToHttp(raw)
  return /^https:\/\//i.test(url) ? url : ""
}

export function fromToken(
  token: Pick<GalleryItem, "contract" | "tokenId" | "title" | "imageUrl" | "auction" | "thumbnailKey"> & {
    animationUrl?: string | null
  },
): PageWork {
  const id = tokenKey(token)
  const image = mediaUrl(token.imageUrl)
  const animation = token.animationUrl ?? ""
  const rawVideo = isVideoUrl(animation) ? mediaUrl(animation) : isVideoUrl(image) ? image : ""
  const lot = token.auction
  const reserve = lot?.bucket === "listed"
  return {
    id,
    thumbnailKey: token.thumbnailKey,
    title: token.title || `#${token.tokenId}`,
    text: "",
    visible: true,
    img: rawVideo && rawVideo === image ? "" : image,
    url: "/" + id.replace(":", "/"),
    program: /^data:text\/html[;,]/i.test(animation) ? animation : undefined,
    video: rawVideo || undefined,
    auction: lot
      ? {
          label: reserve ? "Reserve" : "Top bid",
          value: `${formatEther(BigInt(reserve ? lot.reservePrice : lot.amount))} ETH`,
        }
      : undefined,
  }
}

export async function loadProgram(work: PageWork) {
  if (!work.programUrl) return work.program
  const result = await fetch(work.programUrl, { signal: AbortSignal.timeout(15000) })
  if (!result.ok) throw Error("Could not load the artwork program.")
  return result.text()
}

export function issue(page: ArtistPage) {
  if (!page.name.trim()) return "Enter the artist’s name."
  if (page.url && !httpsLink(page.url)) return "Enter an HTTPS website address."
  if (page.extra && !httpsLink(page.extra)) return "Enter an HTTPS address for the other link."
  if (page.label.trim() && !page.extra) return "Add the other link or remove its label."
  if (!selected(page).length) return "Select at least one work."
  if (selected(page).length > limit) return `Select up to ${limit} works.`
  return ""
}

// Only presentation fields cross the publishing boundary. Titles, media,
// contracts, auction links and bids always come from the indexed artwork.
export function selectionFor(page: ArtistPage): Selection {
  const { name, statement, url, extra, label, sales, tone, layout } = page
  return {
    name,
    statement,
    url,
    extra,
    label,
    sales,
    tone,
    layout,
    items: selected(page).map(({ id, text }) => ({ id, text })),
  }
}

function field(value: unknown, max: number) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
  )
    throw Error("Invalid text field.")
  return value
}
function fields(raw: Record<string, unknown>) {
  if (
    typeof raw.sales !== "boolean" ||
    (raw.tone !== "ink" && raw.tone !== "paper" && raw.tone !== "white") ||
    (raw.layout !== "solo" && raw.layout !== "index")
  )
    throw Error("Invalid display options.")
  const page = emptyPage()
  page.name = field(raw.name, 54)
  page.statement = field(raw.statement, 650)
  page.url = field(raw.url, 350)
  page.extra = field(raw.extra, 350)
  page.label = field(raw.label, 38)
  page.sales = raw.sales
  page.layout = raw.layout
  page.tone = raw.tone
  return page
}

export function parseSelection(raw: unknown): Selection {
  if (
    !raw ||
    typeof raw !== "object" ||
    !("items" in raw) ||
    !Array.isArray(raw.items) ||
    raw.items.length > limit
  )
    throw Error("Invalid selection.")
  const page = fields(raw as Record<string, unknown>)
  const seen = new Set<string>()
  page.items = raw.items.map((item) => {
    const id = field(item.id, 121)
    if (!/^0x[a-f0-9]{40}:(0|[1-9]\d{0,77})$/.test(id) || seen.has(id)) throw Error("Invalid work.")
    seen.add(id)
    return { id, text: field(item.text, 600), visible: true, title: "", url: "", img: "" }
  })
  const error = issue(page)
  if (error) throw Error(error)
  return selectionFor(page)
}

export function applySelection(base: ArtistPage, selection: Selection): ArtistPage {
  const seen = new Map(base.items.map((w) => [w.id, w]))
  const items: PageWork[] = []
  for (const { id, text } of selection.items) {
    const work = seen.get(id)
    if (work) items.push({ ...work, text, visible: true })
    seen.delete(id)
  }
  return {
    ...base,
    ...selection,
    items: [...items, ...[...seen.values()].map((w) => ({ ...w, visible: false }))],
  }
}

export function draftJSON(page: ArtistPage) {
  return JSON.stringify({
    kind: "pnd-artist-page",
    version: 2,
    ...page,
    items: page.address
      ? page.items
          .filter((w) => w.visible || w.text)
          .map(({ id, text, visible }) => ({ id, text, visible }))
      : page.items,
  })
}

export function readDraft(json: string, base: ArtistPage): ArtistPage {
  const raw = JSON.parse(json)
  if (raw?.kind !== "pnd-artist-page" || raw.version !== 2 || !Array.isArray(raw.items))
    throw Error("Choose an artist page draft from Studio.")
  if (raw.address !== base.address) throw Error("Open the draft in the editor for its original artist.")
  const page = { ...fields(raw), address: base.address }
  const available = new Map(base.items.map((w) => [w.id, w]))
  if (raw.items.length > (base.address ? available.size : limit))
    throw Error("Load the original works before opening this draft.")
  const seen = new Set<string>()
  page.items = raw.items.map((w: PageWork) => {
    const id = field(w.id, 121),
      text = field(w.text, 600)
    if (seen.has(id) || typeof w.visible !== "boolean") throw Error("Invalid draft.")
    seen.add(id)
    if (base.address) {
      const original = available.get(id)
      if (!original) throw Error("Load the original works before opening this draft.")
      available.delete(id)
      return { ...original, text, visible: w.visible }
    }
    if (
      !/^file-[a-f0-9-]{36}$/.test(id) ||
      typeof w.img !== "string" ||
      !/^data:image\/(png|webp|jpeg);base64,[a-zA-Z0-9+/]+=*$/.test(w.img) ||
      typeof w.url !== "string" ||
      (w.url && !httpsLink(w.url))
    )
      throw Error("Invalid image or link.")
    if (
      w.program !== undefined &&
      (typeof w.program !== "string" ||
        w.program.length > 16_000_000 ||
        !/^data:text\/html;base64,[a-zA-Z0-9+/]+=*$/.test(w.program))
    )
      throw Error("Invalid artwork program.")
    return {
      id,
      text,
      visible: w.visible,
      title: field(w.title, 110),
      url: w.url,
      img: w.img,
      program: w.program,
    }
  })
  page.items.push(...[...available.values()].map((w) => ({ ...w, visible: false, text: "" })))
  if (selected(page).length > limit) throw Error("Too many works.")
  return page
}
