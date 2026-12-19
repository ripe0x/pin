import type { NextRequest } from "next/server"
import { isCrawlerUserAgent } from "@/lib/crawler-agent"
import { requestMissing } from "@/lib/media-delivery"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import { parseThumbnailRequests } from "@/lib/thumbnail-demand"

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin")
  if (!origin || (origin !== req.nextUrl.origin && origin !== req.nextUrl.protocol + "//" + req.headers.get("host"))
    || isCrawlerUserAgent(req.headers.get("user-agent"))) {
    return new Response(null, { status: 403 })
  }
  if (req.headers.get("content-type") !== "application/json") return new Response(null, { status: 415 })
  const size = Number(req.headers.get("content-length"))
  if (!Number.isSafeInteger(size) || size < 1 || size > 4096) return new Response(null, { status: 413 })
  const limit = checkRateLimit("thumbnail-demand", getClientIp(req), 60_000, 10)
  if (!limit.ok) return new Response(null, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } })
  const refs = parseThumbnailRequests(await req.json().catch(() => null))
  if (!refs) return new Response(null, { status: 400 })
  return new Response(null, { status: await requestMissing(refs) ? 204 : 503 })
}
