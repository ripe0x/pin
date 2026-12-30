import { type NextRequest } from "next/server"
import { getTokenMediaFromMetadata } from "@/lib/indexer-queries"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ contract: string; tokenId: string }> },
) {
  const { contract, tokenId } = await params
  if (!/^0x[a-f0-9]{40}$/.test(contract) || !/^\d{1,78}$/.test(tokenId))
    return new Response(null, { status: 400 })
  if (!checkRateLimit("artwork-program", getClientIp(req), 60_000, 40).ok)
    return new Response(null, { status: 429 })
  const media = await getTokenMediaFromMetadata([{ contract, tokenId }]).catch(() => null)
  if (!media) return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } })
  const data = media.get(contract + ":" + tokenId)?.animationUrl
  if (!data || data.length > 16_000_000 || !/^data:text\/html[;,]/i.test(data))
    return new Response(null, { status: 404 })
  return new Response(data, {
    headers: {
      "Content-Type": "text/plain;charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  })
}
