import { isAddress } from "viem"
import { sql } from "@/lib/db"
export async function GET(req:Request){
  const holder=new URL(req.url).searchParams.get("holder")?.toLowerCase()
  if(!holder||!isAddress(holder))return new Response(null,{status:400})
  if(!sql)return new Response(null,{status:503})
  const rows=await sql`select c.project,count(*)::int as copies,
    (select max(at_time)::int from tbd_sepolia_activity a where a.project=c.project and kind in ('note','complete','art','failed','funded','opened')) as latest
    from tbd_sepolia_copies c where c.holder=${holder} group by c.project`
  return Response.json(rows,{headers:{"Cache-Control":"no-store"}})
}
