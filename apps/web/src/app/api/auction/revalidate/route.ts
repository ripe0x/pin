import { NextRequest, NextResponse } from "next/server"
import { auctionTokenTag } from "@/lib/auctions"
import { expireAuctionLists } from "@/lib/landing-auctions"
import { pgCacheInvalidate } from "@/lib/pg-cache"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import { parseWork } from "@/lib/work-record"

/**
 * Called by the auction panel after a bid, settlement, cancellation or reserve
 * change confirms, so the next read asks the index instead of a cache. It only
 * makes copies expire early. It changes no stored facts, so it needs no
 * signature.
 */
export async function POST(req: NextRequest) {
  const limit = checkRateLimit("auction-revalidate", getClientIp(req), 60_000, 20)
  if (!limit.ok) {
    return NextResponse.json({ ok: false }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } })
  }
  const contract = req.nextUrl.searchParams.get("contract") ?? ""
  const tokenId = req.nextUrl.searchParams.get("tokenId") ?? ""
  const ref = contract.startsWith("0x") ? parseWork(contract, tokenId) : null
  if (!ref) return NextResponse.json({ ok: false }, { status: 400 })
  await Promise.all([
    pgCacheInvalidate(auctionTokenTag(ref.contract, ref.tokenId)),
    pgCacheInvalidate(`current-owner:${ref.contract}:${ref.tokenId}`),
    expireAuctionLists(),
  ])
  return NextResponse.json({ ok: true })
}
