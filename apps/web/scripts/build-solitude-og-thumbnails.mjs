// Regenerate with pnpm --filter @pin/web exec tsx scripts/build-solitude-og-thumbnails.mjs
// Keep the four fixed editorial works available without live gateway requests.
import { writeFile } from "node:fs/promises"
import { readBounded } from "@pnd/media/node"
import sharp from "sharp"
import { images } from "../src/lib/solitude-gallery.ts"
import { cardHeight, maxWorks } from "../src/lib/artist-grid.ts"

const thumbnails = {}
for (const id of images.slice(0, maxWorks)) {
  const url = "https://arweave.net/" + id
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(url + " returned " + response.status)
  const bytes = await readBounded(response, 8 * 1024 * 1024)
  const image = await sharp(bytes, { limitInputPixels: 20_000_000 })
    .rotate().resize(cardHeight, cardHeight, { fit: "inside" })
    .webp({ quality: 95 }).toBuffer()
  thumbnails[url] = image.toString("base64")
}
await writeFile(new URL("../src/app/share/artist/solitude-thumbnails.json", import.meta.url),
  JSON.stringify(thumbnails, null, 2) + "\n")
