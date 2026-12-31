"use client"

import { period, durationText, tickSeconds, graceSeconds } from "@/lib/tbd-time"
import Link from "next/link"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { Icon } from "../artist-page/PageChrome"
import gallery from "../discovery/pages.module.css"
import { calculate, eth, type Fields } from "@/lib/tbd-draft"
import { availability, mediaUrl, offer, previewSale, type Sale } from "@/lib/tbd-collector"
import { payoutAtDay } from "@/lib/tbd-draft"
import { Activity } from "./Activity"
import { summarize,type Ledger } from "@/lib/tbd-activity"
import j from "./journey.module.css"
import { PreviousWork } from "./PreviousWork"
import styles from "./tbd.module.css"

export const days = period

function Question({ title, children }: { title: string; children: ReactNode }) {
  return <details className={gallery.details}>
    <summary className={gallery.row}>{title}<Icon name="plus" /></summary>
    <div>{children}</div>
  </details>
}

export function compact(value: bigint) {
  if (value && value < 10000000000000n) return "<0.00001 ETH"
  const rounded = (value + 5000000000000n) / 10000000000000n * 10000000000000n
  return (rounded === value ? "" : "≈") + eth(rounded)
}

export function timeLeft(seconds: number) {
  if (seconds <= 60) return "Less than a minute"
  if (seconds <= 3600) return Math.ceil(seconds / 60) + " min"
  if (seconds <= 86400) return Math.ceil(seconds / 3600) + " hr"
  return durationText(Math.ceil(seconds / 86400)*86400)
}

function Breakdown({ d, sale }: { d: Fields; sale: Sale }) {
  const live = sale.phase==="ended" || sale.phase==="streaming"
  const scale = sale.scale ?? tickSeconds
  const label = scale===86400?"Day":scale===60?"Minute":"Second"
  const today = live ? Math.max(0,Math.min(+d.stream,Math.floor((sale.now-sale.streamStart)/scale))) : 0
  const [selected,setDay]=useState<number>()
  const day=selected??today
  const single = { ...d, minimum: "1" }
  const { unit, advance } = calculate(single)
  const projected=payoutAtDay(single,day)
  const fees=projected.fees
  const refund=live&&selected===undefined?sale.refund:live&&sale.streamStart+day*scale>=sale.streamEnd?0n:projected.refund
  const artist=unit-fees-refund
  return <>
    <p>Of each {eth(unit)} early purchase, {eth(advance)} goes to the artist upfront and {eth(fees)} to PND. The balance is released over {durationText(+d.stream*scale)}.</p>
    <div className={styles.single}>
      <label>{live&&selected===undefined?"Now · ":""}{label} {day} of {d.stream}
        <input type="range" min={0} max={d.stream} value={day} aria-label={label+"s after funding"}
          onChange={e => setDay(e.currentTarget.valueAsNumber)} />
      </label>
      {live&&selected!==undefined&&<button className={j.jump} onClick={()=>setDay(undefined)}>Return to now</button>}
      <dl>
        <div><dt>Available to artist</dt><dd>{compact(artist)}</dd></div>
        <div><dt>Refundable per token</dt><dd>{compact(refund)}</dd></div>
      </dl>
    </div>
    <p>Returning a token permanently burns it. Its refundable balance reaches zero after {durationText(+d.stream*scale)} or {durationText(sale.grace ?? graceSeconds)} after the artist marks the work complete, whichever comes first.</p>
    {sale.streamEnd > 0 && <p>Refunds {sale.now >= sale.streamEnd ? "closed" : "close"} {new Date(sale.streamEnd * 1000).toUTCString()}.</p>}
  </>
}

export type Note = { id: string; text: string; media: string; date: string }
export function CampaignPage({ fields: d, artist, address, image, description, backing, live,
  published = false, animation = "", notes = [], project, share, management, ledger, locked, editing = false }: {
  fields: Fields; artist: string; address?: string; image: string; description: string
  backing?: ReactNode; live?: Sale; published?: boolean; animation?: string; notes?: Note[]
  project?: string; share?: ReactNode; management?: ReactNode; ledger?:Ledger; locked?:boolean; editing?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const [copy,focusCopy]=useState("")
  useEffect(()=>{const n=location.hash.match(/^#copy-([1-9]\d{0,76})$/)?.[1];if(n)focusCopy(n)},[])
  const [collectors,show]=useState(false)
  const viewer=useRef<HTMLDialogElement>(null)
  const sale = live ?? previewSale(d)
  const { unit, total, count, floor } = calculate(d)
  const title = d.title.trim() || "Untitled"
  const summary=ledger&&summarize(ledger.events,Number(count))
  const people=summary?.people.length
  const raised = sale.sold * unit
  const reached = total > 0 && raised >= total
  const open = sale.phase === "open"
  const funded = sale.phase === "streaming" || sale.phase === "ended"
  const percent = total ? Number(raised * 100n / total) : 0
  const later = sale.publicOpen
  const fact = availability(d, sale)
  const current = offer(d, sale)
  const needed = live && count > sale.sold ? String(count - sale.sold) + " more needed" : d.minimum + " required"
  const long = description.length > 210 || description.split("\n").length > 5
  const status = sale.phase === "failed" ? "Funding goal missed" : sale.phase === "closed" ? "Sale ended"
    : sale.phase === "scheduled" ? "Opens in " + timeLeft(sale.start - sale.now)
    : sale.phase === "inactive" ? "Sale hasn’t started" : sale.phase==="ended"&&!published ? "Payout ended · Artwork pending" : sale.completed && published ? "Completed" : published ? "Artwork released"
    : sale.completed ? "Marked complete" : funded ? "Funded" : reached ? "Goal reached" : percent + "% funded"
  return <article className={`${gallery.split} ${styles.campaign}`}>
    <div className={`${gallery.showpiece} ${styles.token}`}>
      <figure className={styles.card}>
        {mediaUrl(image,true)&&published?<><button style={{width:"100%",cursor:"zoom-in"}} aria-label="View full artwork" onClick={()=>viewer.current?.showModal()}><img src={mediaUrl(image,true)} alt={title} referrerPolicy="no-referrer"/></button>
          <dialog ref={viewer} className={j.viewer} onClick={()=>viewer.current?.close()}><img src={mediaUrl(image,true)} alt={title} referrerPolicy="no-referrer"/><button>Close</button></dialog></>:mediaUrl(image, true) && <img width={400} height={520} referrerPolicy="no-referrer" alt={`${title} by ${artist}`} src={mediaUrl(image, true)} />}
        <figcaption>
          {mediaUrl(animation) && <a href={mediaUrl(animation)} target="_blank" rel="noreferrer">Open artwork ↗</a>}
          {!management && !published && sale.phase !== "failed" && <>Each copy is numbered. The finished work appears on the token when the artist adds it. </>}
          {!management && <Link href="/tbd">About TBD ↗</Link>}
        </figcaption>
      </figure>
    </div>
    <div className={`${gallery.copy} ${styles.campaignCopy}`}>
      <h1>{title}{copy&&live&&ledger?.events.some(e=>e.token&&["early","remint","public"].includes(e.kind)&&BigInt(copy)>=BigInt(e.token)&&BigInt(copy)<BigInt(e.token)+BigInt(e.qty||1))&&<small> #{copy}</small>}</h1>
      <div className={styles.byline}>
        {address ? <Link prefetch={false} className={gallery.credit} href={`/artist/${address}`}>
          <bdi>{artist}</bdi> <Icon name="arrow" />
        </Link> : <span className={gallery.credit}>{artist}</span>}
        {share}
      </div>
      {!editing && description && <div className={styles.story}>
        <p>{long && !expanded ? description.split("\n").slice(0, 5).join("\n").slice(0, 210).trimEnd() + "…" : description}</p>
        {long && <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "Show less" : "Read more"}</button>}
      </div>}
      {!editing && <div className={styles.progress}>
        <div><span>{live ? <><b>{eth(raised)}</b> of {eth(total)}</> : <>Funding goal <b>{eth(total)}</b></>}</span>
          <span>{live ? status : days(d.duration)}</span></div>
        {(open || sale.phase === "closed") && <div className={styles.meter} aria-hidden><i style={{width: Math.min(100, percent) + "%"}} /></div>}
        <div><span>{live ? `${sale.sold} ${sale.sold===1n?"copy":"copies"}${funded?" in early sale":""}` : ""}{!!people&&<> · <a className={j.jump} href="#activity" onClick={()=>show(true)}>{people} {people===1?"collector":"collectors"}</a></>}{!people&&!reached && open && (live ? " · " : "") + needed}</span>
          {open && live && <time title={new Date(sale.end * 1000).toUTCString()}>{timeLeft(sale.end - sale.now)} left</time>}</div>
      </div>}
      {funded&&summary&&summary.later>0n&&!editing&&<p className={styles.termsLine}>{eth(summary.later)} in subsequent sales · {eth(summary.sales-summary.returns)} total after returns</p>}
      {management ?? <>
      {open&&reached&&<p className={styles.termsLine}>Goal reached. You can still collect until the sale ends.</p>}
      {open&&floor>unit&&<p className={styles.termsLine}>Later copies will cost at least {eth(floor)}.</p>}
      {fact&&<p className={styles.termsLine}>{fact.split(" · ").filter(f=>!f.startsWith("Later sales")).join(" · ")}</p>}
      {funded&&sale.phase==="streaming"&&sale.completed&&<p>Returns close {new Date(sale.streamEnd*1000).toUTCString()}.</p>}
      {backing ?? (current && <button type="button" className={gallery.prime} disabled>
        <span>{current.label}</span><span>{eth(current.price)}</span>
      </button>)}
      {open && !reached && <small>If the campaign misses its goal, return your token for a full refund.</small>}
      {later && current && <small>Public sale copies have no refund rights.</small>}
      {sale.phase === "failed" ? <p>Holders can return each copy for {eth(unit)}. Network fees are separate.</p> :
        <Question title="How funding works">
          <Breakdown d={d} sale={sale} />
        </Question>}
      <Question title="Edition details">
        <p>{funded ? `Up to ${sale.cap} copies. ${sale.cap - sale.capacity} currently held.` : supply(d)} The minimum price for later sales is {eth(floor)}.</p>
        {published&&locked!==undefined&&<p>{locked?"Artwork and renderer locked.":"The artist can still revise this edition."}</p>}
        <p>Tokens can be transferred. Any remaining refund rights go to the new owner.</p>
        {+d.wallet > 0 && <p>Limit of {d.wallet} per wallet across all primary sales.</p>}
        {+d.royalty > 0 && <p>Requested resale royalty of {d.royalty}%.</p>}
        {project && <p><a href={`https://sepolia.etherscan.io/address/${project}`} target="_blank" rel="noreferrer">Sepolia contract ↗</a></p>}
      </Question>
      {!published && sale.phase !== "failed" && <Question title="What if the work isn’t finished?">
        <p>Delivery depends on the artist. Payments continue even if the artwork never arrives. The artist can mark the project complete separately from adding the work, closing refunds early.</p>
      </Question>}
      </>}
    </div>
    {ledger&&<Activity ledger={ledger} minimum={Number(count)} collectors={collectors} show={show}/>}
    {notes.filter(n=>!ledger?.events.some(e=>e.kind==="note"&&e.id===n.id)).length > 0 && <section className={styles.previous}>
      <h3>Artist updates</h3>
      {notes.filter(n=>!ledger?.events.some(e=>e.kind==="note"&&e.id===n.id)).map(note => <div className={styles.note} key={note.id}>
        <time>{note.date}</time><div><p>{note.text}</p>
          {mediaUrl(note.media) && <a href={mediaUrl(note.media)} target="_blank" rel="noreferrer">View attachment ↗</a>}
        </div>
      </div>)}
    </section>}
    {address && <PreviousWork address={address} />}
  </article>
}

export function supply(d: Fields) {
  if (+d.limit > 0) return `Up to ${d.limit} early copies. The edition is limited to ${+d.limit + Number(d.reserve || 0)} copies.`
  return "The edition size is the number collected during the campaign" +
    (+d.reserve > 0 ? " plus " + d.reserve + " for later sales." : ".")
}
