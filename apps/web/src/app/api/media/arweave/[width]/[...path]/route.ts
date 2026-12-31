/**
 * Resized Arweave artwork. The outside resizer the other gateways use can't
 * reach arweave.net, so PND fetches and resizes these itself.
 *
 * An Arweave id names fixed bytes, so a result never changes and the CDN can
 * keep it for a year. The function runs once per image and width.
 */
import { type NextRequest, NextResponse } from "next/server"
import sharp from "sharp"
import { arweavePathToFallbackUrls, extractArweavePath } from "@pin/shared"
import { MediaLimitError, readBounded } from "@pnd/media/node"
import { ARWEAVE_WIDTHS, SHARE_WIDTH } from "@/lib/optimize-image-url"
import { decodedPixels } from "@/lib/resize-budget"

export const runtime = "nodejs"

const MAX_BYTES = 40 * 1024 * 1024
/** Pixels held in memory at once. A JPEG counts at the scale it is decoded. */
const MAX_PIXELS = 120_000_000
// Under the platform's function time limit, so a slow gateway ends in a 404
// the page handles instead of a timeout.
const DEADLINE_MS = 8_000

const none = (status: number, cache: string, extra?: HeadersInit) =>
  new NextResponse(null, { status, headers: { "Cache-Control": cache, ...extra } })

/** The first gateway to answer with the file. */
async function fetchOriginal(path: string): Promise<Buffer> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DEADLINE_MS)
  try {
    const response = await Promise.any(
      arweavePathToFallbackUrls(path).map(async (url) => {
        const res = await fetch(url, { signal: controller.signal, cache: "no-store" })
        const type = res.headers.get("content-type") ?? ""
        // Gateways can answer 200 with an HTML page while a file is pending.
        if (!res.ok || !/^(image\/|application\/octet-stream)/i.test(type)) {
          await res.body?.cancel()
          throw new Error(`${res.status} ${type}`)
        }
        return res
      }),
    )
    return await readBounded(response, MAX_BYTES)
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ width: string; path: string[] }> },
) {
  const { width: rawWidth, path: segments } = await params
  const width = Number(rawWidth)
  const path = extractArweavePath(`ar://${segments.map(encodeURIComponent).join("/")}`)
  const share = width === SHARE_WIDTH
  if (!path || segments.includes("..") || !(share || ARWEAVE_WIDTHS.some((w) => w === width))) {
    return none(404, "public, max-age=3600")
  }

  let original: Buffer
  try {
    original = await fetchOriginal(path)
  } catch (error) {
    if (error instanceof MediaLimitError) return none(413, "public, max-age=86400")
    // Not an image, or not on any gateway yet. A new upload can take a while.
    return none(404, "public, max-age=60, s-maxage=300")
  }

  try {
    // Reads only the header, so even a very large file costs nothing here.
    const header = await sharp(original, { limitInputPixels: false }).metadata()
    const pixels = decodedPixels(header, width)
    if (!pixels || pixels > MAX_PIXELS) return none(413, "public, max-age=86400")
    const image = sharp(original, { limitInputPixels: header.width! * header.height! })
      .rotate()
      .resize({ width, withoutEnlargement: true })
    // Social sites want a JPEG, which has no transparency.
    const body = share
      ? await image.flatten({ background: "#f9f9f7" }).jpeg({ quality: 85 }).toBuffer()
      : await image.webp({ quality: 80 }).toBuffer()
    return new NextResponse(new Uint8Array(body), {
      headers: {
        "Content-Type": share ? "image/jpeg" : "image/webp",
        "Cache-Control": "public, max-age=31536000, immutable",
        "Netlify-CDN-Cache-Control": "public, durable, max-age=31536000, immutable",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch {
    return none(415, "public, max-age=86400")
  }
}
