import { NextRequest, NextResponse } from "next/server"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import { getCachedTokenRefs } from "@/lib/artist-cache"
import { tokenKey } from "@/lib/artist-page"
import { verifyChange } from "@/lib/artist-page-signature"
import { saveArtistPage } from "@/lib/artist-page-store"

const error = (status: number, message: string) => NextResponse.json({ error: message }, { status })

export async function PUT(req: NextRequest, { params }: { params: Promise<{ address: string }> }) {
  const address = (await params).address.toLowerCase()
  if (!checkRateLimit("artist-page", getClientIp(req), 60_000, 10).ok)
    return error(429, "Too many requests. Try again in a minute.")
  const origin = req.headers.get("origin")
  if (
    !origin ||
    (origin !== req.nextUrl.origin && origin !== req.nextUrl.protocol + "//" + req.headers.get("host"))
  )
    return error(403, "Open the editor on this site.")
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return error(415, "Expected page data.")
  const size = Number(req.headers.get("content-length"))
  if (!Number.isSafeInteger(size) || size < 1 || size > 100_000)
    return error(413, "Page data is missing or too large.")
  const change = await verifyChange(
    await req.json().catch(() => null),
    address,
    origin,
    Math.floor(Date.now() / 1000),
  )
  if (!change) return error(403, "This signature is invalid or has expired. Sign the page again.")
  try {
    if (change.selection) {
      const available = new Set((await getCachedTokenRefs(address)).map(tokenKey))
      if (!change.selection.items.every((item) => available.has(item.id)))
        return error(400, "Select works indexed for this artist.")
    }
    if (!(await saveArtistPage(change)))
      return error(409, "This page has changed. Save your draft and reload before editing.")
    return NextResponse.json({ revision: change.revision + 1 })
  } catch {
    return error(503, "Publishing is unavailable. Download your draft and try again later.")
  }
}
