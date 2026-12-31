import {createServer} from "node:http"
import {randomBytes} from "node:crypto"
import {sql} from "./db.ts"

// Optional private service. The web app only proxies requests and never reads subscriber data.
export function startAlerts(){
  const {TBD_ALERT_SECRET:secret,TBD_ALERT_FROM:from,TBD_ALERT_ORIGIN:origin,TBD_RESEND_KEY:key,TBD_ALERT_PORT:port}=process.env
  if(!secret||!from||!key||!port||!origin?.startsWith("https://"))return
  const base=origin.replace(/\/$/,"")
  async function send(email:string,subject:string,text:string,id:string){
    const result=await fetch("https://api.resend.com/emails",{method:"POST",
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+key,"Idempotency-Key":id},
      body:JSON.stringify({from,to:[email],subject,text}),signal:AbortSignal.timeout(10000)})
    if(!result.ok)throw Error("Delivery failed")
  }
  createServer(async(req,res)=>{
    if(req.method!=="POST"||req.headers.authorization!=="Bearer "+secret)return void res.writeHead(403).end()
    try{
      let raw=""
      for await(const chunk of req){raw+=chunk;if(raw.length>1500)throw Error()}
      const {project,email,token,action}=JSON.parse(raw)
      if(action==="subscribe"&&/^0x[a-f0-9]{40}$/.test(project)&&typeof email==="string"&&email.length<=254&&/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)){
        const nonce=randomBytes(32).toString("hex")
        const [entry]=await sql`insert into tbd_private.subscriptions(project,email,token,since)
          select project,${email},${nonce},extract(epoch from now())::bigint from tbd_sepolia_projects
          where project=${project} and not exists(select 1 from tbd_private.subscriptions where email=${email} and requested>now()-interval '10 minutes')
          and (select count(*) from tbd_private.subscriptions where requested>now()-interval '1 hour')<100
          on conflict (project,email) do update set requested=now(),token=excluded.token
          where not tbd_private.subscriptions.confirmed and tbd_private.subscriptions.requested<now()-interval '1 day' returning project`
        if(entry)await send(email,"Confirm TBD campaign updates","Confirm alerts for "+base+"/tbd/"+project+"\n\n"+base+"/tbd/alerts?confirm="+nonce+"\n\nIgnore this email if you did not request it.",nonce)
      }else if(typeof token==="string"&&/^[a-f0-9]{64}$/.test(token)){
        if(action==="stop")await sql`delete from tbd_private.subscriptions where token=${token}`
        else if(action==="confirm"){
          const rows=await sql`update tbd_private.subscriptions set confirmed=true where token=${token} and requested>now()-interval '1 day' returning project`
          if(!rows.length)throw Error()
        }else throw Error()
      }else throw Error()
      res.writeHead(204).end()
    }catch{res.writeHead(400).end()}
  }).listen(Number(port))
  const fast = process.env.NEXT_PUBLIC_TBD_REHEARSAL==="1"
  async function tick(){
    try{
      await sql`delete from tbd_private.subscriptions where not confirmed and requested<now()-interval '1 day'`
      const rows=await sql`select s.*,d.deadline, array(
        select distinct kind from tbd_sepolia_activity a where a.project=s.project and a.at_time>s.since
        and kind in ('funded','failed','note','art','complete','opened')) as kinds,
        (select max(at_time) from tbd_sepolia_activity a where a.project=s.project) as last
        from tbd_private.subscriptions s left join tbd_sepolia_deadlines d on s.project=d.project where confirmed`
      const labels:Record<string,string>={funded:"Funding succeeded",failed:"Refunds available",note:"New artist update",
        art:"Artwork published",complete:"Work marked complete",opened:"Public sale opened"}
      for(const row of rows){
        const now=Date.now()/1000
        const closing=row.deadline>now&&row.deadline<=now+(fast?300:3*86400)&&row.deadline!==row.reminded
        const changes:string[]=row.kinds.map((k:string)=>labels[k])
        if(closing)changes.push("Early returns close "+new Date(Number(row.deadline)*1000).toUTCString())
        if(!changes.length)continue
        try{
          await send(row.email,"TBD · "+changes[0],changes.join("\n")+"\n"+base+"/tbd/"+row.project+"\n\nUnsubscribe "+base+"/tbd/alerts?stop="+row.token,
            row.token+"-"+row.last+"-"+Number(closing))
          await sql`update tbd_private.subscriptions set since=greatest(since,${row.last}),reminded=${closing?row.deadline:row.reminded} where token=${row.token}`
        }catch{console.error("[tbd] Alert delivery deferred")}
      }
    }catch{console.error("[tbd] Alert check failed")}
    finally{setTimeout(tick,fast?15000:300000).unref()}
  }
  void tick()
}
