import { NextRequest, NextResponse } from "next/server"
import { hasCacheablePreview } from "@/lib/cacheable-preview"
import { ipfsToHttp } from "@pin/shared"
import { resolveTokenMetadataDirect } from "@/lib/onchain-discovery"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import { isCrawlerUserAgent } from "@/lib/crawler"
import { withRouteContext } from "@/lib/rpc-log"

function unavailable(status: 404 | 503) {
  return NextResponse.json(
    { metadata: null, mediaUri: null },
    { status, headers: { "Cache-Control": "no-store" } },
  )
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ contract: string; tokenId: string }> },
) {
  // Crawlers use the token page's OG tags. Avoid triggering RPC on a cache miss.
  if (isCrawlerUserAgent(req.headers.get("user-agent"))) return unavailable(404)

  const ip = getClientIp(req)
  const rl = checkRateLimit("meta", ip, 60_000, 120)
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate-limited", retryAfter: rl.retryAfter },
      { status: 429, headers: { "Retry-After": String(rl.retryAfter), "Cache-Control": "no-store" } },
    )
  }

  const { contract, tokenId } = await params

  try {
    const metadata = await withRouteContext(
      "/api/meta/[contract]/[tokenId]",
      () => resolveTokenMetadataDirect(contract, tokenId),
    )

    // An unsuccessful fetch can leave a row with only a raw URI during
    // the resolver's cooldown. Let the next request see newly warmed data.
    if (!metadata) return unavailable(503)
    const name = metadata.name?.trim()
    const image = metadata.image?.trim()
    if (!name && !image && !metadata.description?.trim() && !metadata.animation_url?.trim()) {
      return unavailable(metadata.burned ? 404 : 503)
    }

    // Return partial records and historical details for burned tokens, but
    // only give the long cache lifetime to a complete title and preview.
    const cacheable = !metadata.burned && hasCacheablePreview(tokenId, metadata)
    return NextResponse.json(
      { metadata, mediaUri: image ? ipfsToHttp(image) : null },
      {
        headers: {
          "Cache-Control": cacheable
            ? "public, max-age=31536000, s-maxage=86400, stale-while-revalidate=604800"
            : "no-store",
        },
      },
    )
  } catch {
    return unavailable(503)
  }
}
