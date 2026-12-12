import { http } from "viem"
import { type NextRequest, NextResponse } from "next/server"
import { resolveMintCollection } from "@/lib/mint-collections"
import { getPieceToken } from "@/lib/mint-onchain"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"

// Read only the six works in the exhibition, on demand. Never serve the
// artist's document as a same-origin HTML page.
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const release = resolveMintCollection("form-of-solitude")
  if (!release || !/^[1-6]$/.test(id)) return NextResponse.json(null, { status: 404 })
  const budget = checkRateLimit("form-of-solitude", getClientIp(request), 60_000, 24)
  if (!budget.ok) {
    return NextResponse.json(null, { status: 429, headers: { "Retry-After": String(budget.retryAfter) } })
  }
  const transport =
    process.env.NEXT_PUBLIC_USE_LOCAL_RPC === "1"
      ? undefined
      : http("https://mainnet.gateway.tenderly.co", { retryCount: 0, timeout: 10000 })
  const piece = await getPieceToken(release, BigInt(id), transport).catch(() => null)
  const data = piece?.animationUrl
  if (!data || data.length > 16_000_000 || !/^data:text\/html[;,]/i.test(data))
    return NextResponse.json(null, { status: 503 })
  return new Response(data, {
    headers: {
      "Content-Type": "text/plain;charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Cache-Control": "public, max-age=30, s-maxage=30",
    },
  })
}
