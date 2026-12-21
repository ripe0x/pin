import { readFile } from "node:fs/promises"
import { join } from "node:path"

export const dynamic = "force-static"
export const alt = "PND — Be your own platform"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

// Keep /opengraph-image for pages that link to this card directly.
export default async function OGImage() {
  const png = await readFile(join(process.cwd(), "src/app/pnd-share-anton.png"))
  return new Response(png, { headers: { "Content-Type": contentType } })
}
