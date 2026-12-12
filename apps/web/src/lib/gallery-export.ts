import { issue, loadProgram, selected, type ArtistPage } from "./artist-page"
import { galleryDocument } from "./gallery-export-program"
import { downloadBlob } from "./homage/art"

export function saveDownload(name: string, blob: Blob) {
  downloadBlob(blob, name)
}

const imageType = /^image\/(avif|gif|jpeg|png|svg\+xml|webp)$/i
const maxBytes = 24_000_000

function link(value: string) {
  if (!value) return ""
  const url = value.startsWith("/") && !value.startsWith("//")
    ? new URL(value, "https://pnd.fyi")
    : new URL(value)
  if (url.protocol !== "https:" || url.username || url.password || value.includes("\\")) {
    throw new Error("Use HTTPS links in the gallery.")
  }
  return url.href
}

function dataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

async function resource(src: string) {
  const response = await fetch(src, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error("Could not load the gallery template. Try again.")
  return response
}

async function artwork(src: string, remaining: number): Promise<Blob> {
  // SVG stays in an image element, never a document or inline DOM.
  const inline = /^data:image\/(avif|gif|jpeg|png|svg\+xml|webp)[;,]/i.test(src)
  if (!src || remaining < 1 || (inline && src.length > 3 * remaining + 50)) throw new Error()
  const response = await resource(inline || src.startsWith("/api/media/") ? src : link(src))
  const type = response.headers.get("content-type")?.split(";")[0] ?? ""
  if (!response.body || !imageType.test(type)) throw new Error()
  const reader = response.body.getReader()
  const chunks: BlobPart[] = []
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    remaining -= value.byteLength
    if (remaining < 0) {
      await reader.cancel()
      throw new Error()
    }
    chunks.push(value as Uint8Array<ArrayBuffer>)
  }
  return new Blob(chunks, { type })
}

async function font(name: string, family: string, style = "normal") {
  const blob = await (await resource(`/fonts/${name}.woff2`)).blob()
  const src = await dataUri(new Blob([blob], { type: "font/woff2" }))
  return `@font-face{font-family:${family};font-weight:100 900;font-style:${style};src:url("${src}") format("woff2")}`
}

async function template() {
  const [styles, script, license, sans, serif, italic] = await Promise.all([
    resource("/gallery/gallery.css").then(r => r.text()),
    resource("/gallery/gallery.js").then(r => r.text()),
    resource("/fonts/OFL.txt").then(r => r.text()),
    font("dm-sans", "DM"), font("newsreader", "News"), font("newsreader-italic", "News", "italic"),
  ])
  return { css: [sans, serif, italic, styles].join("\n"), script, license }
}

/** Produce a portable document. Gallery links are absolute and opt-in.
 * Only the visible selection and its public fields belong in the file. */
export async function buildGallery(page: ArtistPage): Promise<string> {
  const error = issue(page)
  if (error) throw new Error(error)
  const selection = selected(page)
  const items = []
  let remaining = maxBytes
  for (const work of selection) {
    const source = await loadProgram(work)
    const program = source ? galleryDocument(source) : null
    if (source && !program) throw new Error(`Could not read the program for “${work.title}”.`)
    if (program) remaining -= new Blob([program]).size
    let img: string
    try {
      const blob = await artwork(work.img, remaining)
      remaining -= blob.size
      if (remaining < 0 || !blob.size || !imageType.test(blob.type)) throw new Error()
      img = await dataUri(blob)
      const image = new Image()
      image.src = img
      await image.decode()
    } catch {
      throw new Error(`Could not include “${work.title}”. Use an accessible still image or remove this work. The gallery limit is 24 MB.`)
    }
    if (work.video && !work.url) throw new Error(`Add a video link for “${work.title}”.`)
    items.push({
      title: work.title,
      text: work.text,
      img,
      program,
      video: Boolean(work.video),
      url: link(work.url),
      auction: Boolean(page.sales && work.auction),
    })
  }
  const profile = {
    name: page.name,
    bio: page.statement,
    website: link(page.url),
    extra: link(page.extra),
    label: page.label,
    address: /^0x[a-f0-9]{40}$/i.test(page.address) ? page.address : "",
    tone: page.tone,
    layout: page.layout,
    items,
  }
  const { css, script, license } = await template()
  // JSON is inert text. Never splice a work, URL or program into executable JS.
  const data = JSON.stringify(profile).replaceAll("<", "\\u003c")
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline'; font-src data:; img-src data:; frame-src data:; media-src data:">
<title>Selected works</title>
<style>${css}</style>
</head><body>
<template id="font-licenses">${license.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</template>
<header></header><main></main><dialog></dialog>
<script type="application/json" id="gallery-data">${data}</script>
<script>${script}</script>
</body></html>`
}
