"use client"
import { useState } from "react"
import { summarize, type Ledger, type Entry } from "@/lib/tbd-activity"
import { eth } from "@/lib/tbd-draft"
import { mediaUrl } from "@/lib/tbd-collector"
import s from "./journey.module.css"

const labels: Record<string,string>={start:"Sale started",opened:"Public sale opened",goal:"Funding goal reached",
  funded:"Campaign funded",failed:"Refunds enabled",art:"Artwork published",complete:"Work marked complete",note:"Artist update"}
export function dateLabel(at:number) {
  return new Date(at*1000).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"})
}
function Identity({address,name,avatar}:{address:string;name?:string;avatar?:string}) {
  return <a className={s.identity} href={"/artist/"+address} title={address}>
    {avatar && mediaUrl(avatar,true) && <img alt="" referrerPolicy="no-referrer" src={mediaUrl(avatar,true)}/>}
    {name||address.slice(0,6)+"…"+address.slice(-4)}</a>
}
export function Update({entry:e}:{entry:Entry}){
  return <div className={s.update}><b>Artist update</b><p>{e.text}</p>
    {e.media && mediaUrl(e.media,true) && <>
      <img src={mediaUrl(e.media,true)} onError={ev=>ev.currentTarget.hidden=true} alt="" loading="lazy" referrerPolicy="no-referrer"/>
      {mediaUrl(e.media)&&<a href={mediaUrl(e.media)} target="_blank" rel="noreferrer">Open attachment ↗</a>}
    </>}</div>
}
export function Activity({ledger,minimum,collectors,show}:{ledger:Ledger;minimum:number;collectors:boolean;show:(v:boolean)=>void}){
  const [sort,order]=useState("first")
  const [limit,more]=useState(10)
  const {people,feed}=summarize(ledger.events,minimum)
  if(!feed.length)return null
  if(sort==="copies") people.sort((a,b)=>b.copies-a.copies)
  if(sort==="eth") people.sort((a,b)=>a.amount>b.amount?-1:a.amount===b.amount?0:1)
  return <section id="activity" className={s.activity}>
    <header><button aria-pressed={!collectors} onClick={()=>show(false)}>Activity</button>
      <button aria-pressed={collectors} onClick={()=>show(true)}>Collectors <small>{people.length}</small></button>
      {collectors&&<select aria-label="Sort collectors" value={sort} onChange={e=>order(e.target.value)}>
        <option value="first">Earliest first</option><option value="copies">Most copies</option><option value="eth">Most ETH</option>
      </select>}</header>
    {collectors?<>
      <p>Original recipients and purchase totals, before transfers and returns.</p>
      {people.slice(0,limit).map(r=><details key={r.address}><summary className={s.line}>
        <span>{r.name||r.address.slice(0,6)+"…"+r.address.slice(-4)} ＋</span>
        <span>{r.copies} {r.copies===1?"copy":"copies"}</span><span>{eth(r.amount)}</span>
      </summary><p><Identity {...r}/> · {ledger.held[r.address]||0} held now · {r.returned} returned by this wallet</p></details>)}
    </>:feed.slice(0,limit).map((e,i)=><div key={e.tx+":"+i} className={s.line}>
      {e.kind==="note"?<Update entry={e}/>:e.who?<div><Identity address={e.who} name={e.name} avatar={e.avatar}/>{" "}
        {["exit","refund"].includes(e.kind)?"returned":"collected"} {e.qty||1} {(e.qty||1)===1?"copy":"copies"}</div>:<strong>{labels[e.kind]}</strong>}
      <span>{e.amount&&e.amount!=="0"?eth(BigInt(e.amount)):""}</span>
      <time title={new Date(e.at*1000).toUTCString()}>{e.tx?<a href={"https://sepolia.etherscan.io/tx/"+e.tx} target="_blank" rel="noreferrer">{dateLabel(e.at)} ↗</a>:dateLabel(e.at)}</time>
    </div>)}
    {(collectors?people:feed).length>limit&&<button onClick={()=>more(limit+20)}>Show more</button>}
  </section>
}
