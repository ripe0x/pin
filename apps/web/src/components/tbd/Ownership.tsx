"use client"
import { rehearsal } from "@/lib/tbd-time"
import { useEffect,useState } from "react"
import { tokenPreview } from "./token-preview"
import {Alerts} from "./Alerts"
import { mediaUrl,type Campaign } from "@/lib/tbd-collector"
import type { Ledger } from "@/lib/tbd-activity"
import { compact } from "./CampaignPage"
import { dateLabel } from "./Activity"
import s from "./journey.module.css"

export function reminder(c:Campaign) {
  const end=c.sale.phase==="open"?c.sale.end:c.sale.streamEnd
  const stamp=(t:number)=>new Date(t*1000).toISOString().replace(/[-:]/g,"").split(".")[0]+"Z"
  const label=c.sale.phase==="open"?"Sale closes":"Returns close"
  return "data:text/calendar;charset=utf-8,"+encodeURIComponent(["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//PND//TBD//EN","BEGIN:VEVENT",
    "UID:"+c.project+"-"+end+"@pnd.fyi","DTSTAMP:"+stamp(c.sale.now),"DTSTART:"+stamp(end),"DTEND:"+stamp(end+600),
    "SUMMARY:"+label+" · "+c.fields.title.replace(/[\r\n,;\\]/g," "), "URL:"+location.origin+"/tbd/"+c.project.toLowerCase()+"/",
    "BEGIN:VALARM",rehearsal?"TRIGGER:-PT2M":"TRIGGER:-P1D","ACTION:DISPLAY","DESCRIPTION:"+label+(rehearsal?" in two minutes":" tomorrow"),"END:VALARM","END:VEVENT","END:VCALENDAR",""].join("\r\n"))
}
export function Ownership({campaign:c,holdings,ledger,onReturn,demo}:{
  campaign:Campaign;holdings:{id:bigint;amount:bigint}[];ledger?:Ledger;onReturn?:(id:bigint)=>void;demo?:boolean
}) {
  const [view,set]=useState(0)
  const [original,toggle]=useState(false)
  const [saved,save]=useState(false)
  const h=holdings[view]??holdings[0]
  const token=String(h.id)
  const mount=original && c.mount ? "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(tokenPreview(c.fields.title,c.mount.credit,token,Number(c.fields.mountSeed))) : c.pending
  const origin=ledger?.events.find(e=>["public","early","remint"].includes(e.kind)&&e.token&&BigInt(e.token)<=h.id&&h.id<BigInt(e.token)+BigInt(e.qty||1))
  const end=c.sale.phase==="open"?c.sale.end:c.sale.streamEnd
  useEffect(()=>{try {localStorage.setItem("tbd:seen:"+c.project.toLowerCase(),String(ledger?.events.at(-1)?.at||0))}catch{}},[ledger,c.project])
  return <section style={{borderTop:"1px solid #8885",paddingBlock:"1em"}}>
    <h3 style={{fontSize:"1.2em",letterSpacing:"-.035em"}}>You own {holdings.length===1?"#"+token:holdings.length+" copies"}</h3>
    {holdings.length>1&&<select aria-label="Your copy" value={token} style={{appearance:"auto"}} onChange={e=>set(holdings.findIndex(x=>String(x.id)===e.target.value))}>
      {holdings.map(x=><option key={String(x.id)} value={String(x.id)}>#{String(x.id)}</option>)}</select>}
    {origin&&<p className={s.quiet}>First collected {dateLabel(origin.at)}</p>}
    <div className={s.links}>
      <button onClick={()=>toggle(!original)}>{original?"Hide token":"View token"}</button>
      <a href={demo?"/tbd/collected/":"/tbd/collected"}>Collected ↗</a>
      {!demo&&<a href={"https://sepolia.etherscan.io/nft/"+c.project+"/"+token} target="_blank" rel="noreferrer">Onchain ↗</a>}
      <button onClick={()=>navigator.clipboard.writeText(location.origin+location.pathname+(demo?"?view=collector":"")+"#copy-"+token).then(()=>save(true)).catch(()=>save(false))}>{saved?"Copied":"Share copy"}</button>
    </div>
    {original&&<figure><img src={mediaUrl(c.artwork||mount,true)} style={{maxHeight:"42vh",maxWidth:"100%"}} alt={c.fields.title+" #"+token}/><figcaption>{c.fields.title} #{token}</figcaption>
      {c.artwork&&c.pending&&<details><summary>Original mount</summary><img src={mediaUrl(mount,true)} alt="Original token" style={{maxWidth:"55%"}}/></details>}</figure>}
    {h.amount>0n?<div className={s.links}><span>{compact(h.amount)} refundable{c.sale.phase==="streaming"?" until "+new Date(end*1000).toUTCString():""}</span>
      {onReturn&&<button onClick={()=>onReturn(h.id)}>{c.sale.phase==="failed"?"Claim refund":"Return #"+token}</button>}</div>:
      c.sale.phase==="ended"?<p>Refunds closed.</p>:c.sale.publicOpen&&h.id>=c.sale.firstPublic?<p>Public copy · No refund</p>:null}
    {(c.sale.phase==="open"||c.sale.phase==="streaming"&&h.amount>0n)&&<div className={s.links}>
      <a download="TBD.ics" href={typeof window!=="undefined"?reminder(c):undefined}>Add {c.sale.phase==="open"?"sale":"current refund"} deadline to calendar</a></div>}
    <Alerts project={c.project} demo={demo}/>
  </section>
}
