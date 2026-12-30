import { NextRequest, NextResponse } from "next/server"
import { zeroAddress } from "viem"
import { getCachedTokenRefs } from "@/lib/artist-cache"
import { selectArtistWorks, type ArtistSelection } from "@/lib/artist-selected-works"
import { sql } from "@/lib/db"
import { checkRateLimit, getClientIp } from "@/lib/rate-limit"

async function selection(address: string): Promise<ArtistSelection> {
  const refs = await getCachedTokenRefs(address)
  const total = refs.length
  if (!total || !sql) return { total, works: [] }

  // Join only the public gallery inventory. Leave source media and pricing out.
  const rows = await sql<{ idx: number; title: string | null; image: string; collected: boolean }[]>`
    SELECT (w.ord - 1)::int AS idx, left(m.name, 256) AS title,
           coalesce(d.thumbnail_url, d.poster_url) AS image,
           (coalesce(s.owner_count, 0) > 1 OR
             coalesce(o.owner NOT IN (${address}, ${zeroAddress}), false)) AS collected
    FROM unnest(${refs.map(r => r.contract.toLowerCase())}::text[],
                ${refs.map(r => r.tokenId)}::text[]) WITH ORDINALITY AS w(contract, token_id, ord)
    JOIN token_media_delivery d USING (contract, token_id)
    LEFT JOIN token_metadata m USING (contract, token_id)
    LEFT JOIN token_owners o USING (contract, token_id)
    LEFT JOIN token_1155_stats s USING (contract, token_id)
    WHERE d.status = 'ready' AND m.burned IS NOT TRUE
      AND o.owner IS DISTINCT FROM ${zeroAddress}
      AND coalesce(d.thumbnail_url, d.poster_url) IS NOT NULL
    ORDER BY w.ord
  `
  const works = selectArtistWorks(rows.map(row => {
    const ref = refs[row.idx]
    return {
      contract: ref.contract, tokenId: ref.tokenId, surface: ref.platform === "surface",
      title: row.title?.trim() || `${ref.collectionName || "Untitled"} #${ref.tokenId}`,
      imageUrl: row.image, collected: row.collected,
    }
  }))
  return { total, works }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ address: string }> }) {
  const { address } = await params
  if (!/^0x[a-f0-9]{40}$/i.test(address)) return new NextResponse(null, { status: 400 })
  const limit = checkRateLimit("artist-selected-works", getClientIp(req), 60_000, 30)
  if (!limit.ok) return new NextResponse(null, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } })
  return NextResponse.json(await selection(address.toLowerCase()), {
    headers: { "Cache-Control": "public, max-age=60, s-maxage=300" },
  })
}
