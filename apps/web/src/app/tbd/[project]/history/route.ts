import { isAddress } from "viem"
import { sql } from "@/lib/db"

export async function GET(req: Request, { params }: { params: Promise<{ project: string }> }) {
  const project = (await params).project.toLowerCase()
  const holder = new URL(req.url).searchParams.get("holder")?.toLowerCase()
  if (!isAddress(project) || (holder && !isAddress(holder))) return new Response(null, { status: 400 })
  if (!sql) return new Response(null, { status: 503 })
  const [notes, ids, claims] = await Promise.all([
    sql`select id::text as id, body as text, media, to_char(posted at time zone 'UTC','Mon DD, YYYY') as date
        from tbd_sepolia_notes where project = ${project} order by tbd_sepolia_notes.id desc limit 100`,
    holder ? sql`select token from tbd_sepolia_copies where project = ${project} and holder = ${holder} limit 100` : [],
    sql`select coalesce(sum(amount),0)::text as total from tbd_sepolia_claims where project = ${project}`,
  ])
  return Response.json({ claimed: claims[0].total, notes, ids: ids.map(r => r.token) }, { headers: { "Cache-Control": "private, no-store" } })
}
