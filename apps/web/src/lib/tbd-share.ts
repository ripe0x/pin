import sharp from "sharp"
import { tokenPreview } from "../components/tbd/token-preview.js"

// Accept the inline project mount only. Never request a remote URL from metadata.
function inlineMount(uri: string) {
  const prefix = "data:image/svg+xml;base64,"
  if (!uri.startsWith(prefix) || uri.length > 250000) return
  const svg = Buffer.from(uri.slice(prefix.length), "base64").toString("utf8")
  if (!svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"') ||
      /<(?!\/?(?:svg|title|defs|rect|path|g|use|text)\b)|url\s*\(|style\s*=|@|\\|href=(?!"#[pl]\d+")/i.test(svg) ||
      /href\s+=|<svg[\s\S]+<svg\b/i.test(svg)) return
  return Buffer.from(svg)
}

export async function shareImage(title: string, artist: string, pending: string) {
  const render = (source: Buffer) => sharp(source, { limitInputPixels: 2_000_000 }).resize(450, 585).png().toBuffer()
  const source = inlineMount(pending)
  const card = (source && await render(source).catch(() => null)) ||
    await render(Buffer.from(tokenPreview(title, artist, "0", 32)))
  const escape = (s: string) => s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
  const lines: string[] = []
  let row = ""
  for (const word of Array.from(title).slice(0, 100).join("").match(/\S{1,18}/gu) || []) {
    if (row && row.length + word.length > 17) { lines.push(row); row = "" }
    row += (row ? " " : "") + word
  }
  lines.push(row)
  const size = Math.min(86, Math.floor(330 / lines.length), Math.floor(880 / Math.max(...lines.map(l => l.length))))
  const plate = Buffer.from(`<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
    <rect width="1200" height="630" fill="#171715"/>
    <g fill="#f6f4eb" font-family="sans-serif">
      <text x="60" y="84" font-size="42" font-weight="bold">TBD</text>
      ${lines.map((l,i) => `<text x="58" y="${320 + (i - (lines.length - 1)/2)*size}" font-family="serif" font-size="${size}">${escape(l)}</text>`).join("")}
      <text x="60" y="554" font-size="33">${escape(artist.length > 26 ? artist.slice(0,25)+"…" : artist)}</text>
    </g></svg>`)
  return sharp(plate).composite([{ input: card, left: 726, top: 22 }]).png().toBuffer()
}
