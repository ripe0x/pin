import { isAddress } from "viem"
import { sql } from "@/lib/db"

export async function GET(req: Request, { params }: { params: Promise<{ project: string }> }) {
  const project = (await params).project.toLowerCase()
  const holder = new URL(req.url).searchParams.get("holder")?.toLowerCase()
  if (!isAddress(project) || (holder && !isAddress(holder))) return new Response(null, { status: 400 })
  if (!sql) return new Response(null, { status: 503 })
  const [notes, ids, claims, events, held] = await Promise.all([
    sql`select id::text as id, body as text, media, to_char(posted at time zone 'UTC','Mon DD, YYYY') as date
        from tbd_sepolia_notes where project = ${project} order by tbd_sepolia_notes.id desc limit 100`,
    holder ? sql`select token from tbd_sepolia_copies where project = ${project} and holder = ${holder}` : [],
    sql`select coalesce(sum(amount),0)::text as total from tbd_sepolia_claims where project = ${project}`,
    sql`select a.kind,a.at_time::int as at,a.recipient as who,a.copies::int as qty,a.amount::text,
        a.token,a.tx,n.body as text,n.media,a.note_id::text as id,e.ens_name as name,e.avatar_url as avatar
        from tbd_sepolia_activity a left join tbd_sepolia_notes n on a.project=n.project and a.note_id=n.id
        left join ens_identities e on a.recipient=e.address
        where a.project=${project} order by a.height,a.seq`,
    sql`select holder,count(*)::int as copies from tbd_sepolia_copies where project=${project} group by holder`,
  ])
  return Response.json({ ledger:{events,held:Object.fromEntries(held.map(r=>[r.holder,r.copies]))}, claimed: claims[0].total, notes, ids: ids.map(r => r.token) }, { headers: { "Cache-Control": "private, no-store" } })
}
