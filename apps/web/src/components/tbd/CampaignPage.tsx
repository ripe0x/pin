"use client"

import Link from "next/link"
import { useState, type ReactNode } from "react"
import { Icon } from "../artist-page/PageChrome"
import gallery from "../discovery/pages.module.css"
import { calculate, eth, EXIT_GRACE_DAYS, type Fields } from "@/lib/tbd-draft"
import { availability, mediaUrl, offer, previewSale, type Sale } from "@/lib/tbd-collector"
import { payoutAtDay } from "@/lib/tbd-draft"
import { PreviousWork } from "./PreviousWork"
import styles from "./tbd.module.css"

export const days = (value: string) => value + (value === "1" ? " day" : " days")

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
  return days(String(Math.ceil(seconds / 86400)))
}

function Breakdown({ d, sale }: { d: Fields; sale: Sale }) {
  const [day, setDay] = useState(0)
  const single = { ...d, minimum: "1" }
  const { unit, advance } = calculate(single)
  const { artist, refund, fees } = payoutAtDay(single, day)
  return <>
    <p>Of each {eth(unit)} early purchase, {eth(advance)} goes to the artist upfront and {eth(fees)} to PND. The balance is released over {days(d.stream)}.</p>
    <div className={styles.single}>
      <label>Day {day} of {d.stream}
        <input type="range" min={0} max={d.stream} value={day} aria-label="Days after funding"
          onChange={e => setDay(e.currentTarget.valueAsNumber)} />
      </label>
      <dl>
        <div><dt>Available to artist</dt><dd>{compact(artist)}</dd></div>
        <div><dt>Refundable per token</dt><dd>{compact(refund)}</dd></div>
      </dl>
    </div>
    <p>Returning a token permanently burns it. Its refundable balance reaches zero after {days(d.stream)} or {EXIT_GRACE_DAYS} days after the artist marks the work complete, whichever comes first.</p>
    {sale.streamEnd > 0 && <p>Refunds {sale.now >= sale.streamEnd ? "closed" : "close"} {new Date(sale.streamEnd * 1000).toUTCString()}.</p>}
  </>
}

export type Note = { id: string; text: string; media: string; date: string }
export function CampaignPage({ fields: d, artist, address, image, description, backing, live,
  published = false, animation = "", notes = [], project, share, management, editing = false }: {
  fields: Fields; artist: string; address?: string; image: string; description: string
  backing?: ReactNode; live?: Sale; published?: boolean; animation?: string; notes?: Note[]
  project?: string; share?: ReactNode; management?: ReactNode; editing?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const sale = live ?? previewSale(d)
  const { unit, total, count, floor } = calculate(d)
  const title = d.title.trim() || "Untitled"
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
    : sale.phase === "inactive" ? "Sale hasn’t started" : sale.completed && published ? "Completed" : published ? "Artwork released"
    : sale.completed ? "Marked complete" : funded ? "Funded" : reached ? "Goal reached" : percent + "% funded"
  return <article className={`${gallery.split} ${styles.campaign}`}>
    <div className={`${gallery.showpiece} ${styles.token}`}>
      <figure className={styles.card}>
        {mediaUrl(image, true) && <img width={400} height={520} referrerPolicy="no-referrer" alt={`${title} by ${artist}`} src={mediaUrl(image, true)} />}
        <figcaption>
          {mediaUrl(animation) && <a href={mediaUrl(animation)} target="_blank" rel="noreferrer">Open artwork ↗</a>}
          {!management && !published && sale.phase !== "failed" && <>Each copy is numbered. The finished work appears on the token when the artist adds it. </>}
          {!management && <Link href="/tbd">About TBD ↗</Link>}
        </figcaption>
      </figure>
    </div>
    <div className={`${gallery.copy} ${styles.campaignCopy}`}>
      <h1>{title}</h1>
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
        <div><span>{live ? `${sale.sold} collected` : ""}{!reached && open && (live ? " · " : "") + needed}</span>
          {open && live && <time title={new Date(sale.end * 1000).toUTCString()}>{timeLeft(sale.end - sale.now)} left</time>}</div>
      </div>}
      {management ?? <>
      {fact && <p className={styles.termsLine}>{fact}</p>}
      {backing ?? (current && <button type="button" className={gallery.prime} disabled>
        <span>{current.label}</span><span>{eth(current.price)}</span>
      </button>)}
      {open && !reached && <small>If the campaign misses its goal, return your token for a full refund.</small>}
      {later && current && <small>Public sale copies have no refund rights.</small>}
      {sale.phase === "failed" ? <p>Return your token for a full refund of {eth(unit)}. Network fees are separate.</p> :
        <Question title="How funding works">
          <Breakdown d={d} sale={sale} />
        </Question>}
      <Question title="Edition details">
        <p>{funded ? `Up to ${sale.cap} copies. ${sale.cap - sale.capacity} currently held.` : supply(d)} The minimum price for later sales is {eth(floor)}.</p>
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
    {notes.length > 0 && <section className={styles.previous}>
      <h3>Artist updates</h3>
      {notes.map(note => <div className={styles.note} key={note.id}>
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
