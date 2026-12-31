import { NextRequest, NextResponse } from "next/server"
import { isCrawlerUserAgent } from "@/lib/crawler"
import { within } from "@/lib/db"
import { readEnsIdentities } from "@/lib/ens-identity-store"
import { getAuctionForToken } from "@/lib/auctions"
import { readTokenTransfersOnchain } from "@/lib/onchain-discovery"
import { provenanceEntries } from "@/lib/provenance"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"
import { withRouteContext } from "@/lib/rpc-log"
import { getWork, getWorkHistory, parseWork } from "@/lib/work-record"

const noStore = { "Cache-Control": "no-store" }
const fail = (status: number, headers = {}) =>
  NextResponse.json({ entries: null }, { status, headers: { ...noStore, ...headers } })

/**
 * History for a token the worker does not follow, asked for by a visitor
 * opening the provenance panel. Each new token costs a paid archive query, so
 * this answers only for works PND can show, never for crawlers, and within a
 * budget per visitor and per instance.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ contract: string; tokenId: string }> }) {
  const { contract, tokenId } = await params
  const ref = parseWork(contract, tokenId)
  if (!ref || !contract.startsWith("0x") || isCrawlerUserAgent(req.headers.get("user-agent"))) return fail(404)
  const visitor = checkRateLimit("history", getClientIp(req), 60_000, 20)
  const instance = visitor.ok ? checkRateLimit("history-all", "all", 60_000, 60) : visitor
  if (!instance.ok) return fail(429, { "Retry-After": String(instance.retryAfter) })

  try {
    const work = await getWork(ref.contract, ref.tokenId)
    if (!work) return fail(404)
    const [history, auction] = await Promise.all([
      getWorkHistory(ref.contract, ref.tokenId),
      getAuctionForToken(ref.contract, ref.tokenId).catch(() => null),
    ])
    if (!work.isErc1155 && !history.moves.length) {
      const moves = await within(Promise.resolve(withRouteContext("/api/history/[contract]/[tokenId]", () =>
        readTokenTransfersOnchain(ref.contract, ref.tokenId))), 12_000)
      history.moves = moves.map((m) => ({ from: m.from, to: m.to, amount: null, time: String(m.timestamp), tx: m.txHash }))
      const people = await readEnsIdentities(moves.flatMap((m) => [m.from, m.to]))
      for (const [address, { ensName }] of people) if (ensName) history.names[address] = ensName
    }
    const entries = provenanceEntries(history, work.isErc1155, auction?.marketAddress)
      .map(({ amount, priceWei, ...entry }) => ({
        ...entry,
        ...(amount !== undefined && { amount: amount.toString() }),
        ...(priceWei !== undefined && { priceWei: priceWei.toString() }),
      }))
    return NextResponse.json({ entries }, { headers: { "Cache-Control": "private, max-age=60" } })
  } catch {
    return fail(503)
  }
}
