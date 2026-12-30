"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { studioToolHref } from "@/lib/studio-tools"
import {
  calculate, draftKey, emptyDraft, eth, EXIT_GRACE_DAYS, FEE_BPS, ideaFields, ideaKey,
  readDraft, type Draft, type Field, type Fields,
} from "@/lib/tbd-draft"
import { Amount } from "./Amount"
import { PreviousWork, SelectedWorks } from "./PreviousWork"
import { tokenPreview } from "./token-preview"
import styles from "./tbd.module.css"

const supplyKeys: Field[] = ["limit", "reserve", "floor", "wallet", "royalty"]
const days = (value: string) => value + (value === "1" ? " day" : " days")
const feePercent = Number(FEE_BPS) / 100

function Card({ title, artist, limit, preview = false }: {
  title: string; artist: string; limit: string; preview?: boolean
}) {
  const [index, setIndex] = useState(1)
  const cap = Number(limit) > 0 ? Number(limit) : 9999999
  const id = Math.min(index, cap)
  const src = useMemo(() => {
    const svg = tokenPreview(title.trim() || "Untitled", artist, String(id))
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
  }, [title, artist, id])

  return <figure className={styles.card}>
    <img width={400} height={520} alt={`${title || "Untitled"} by ${artist}, token #${id}`} src={src} />
    {!preview && <figcaption>
      <div className={styles.line}>
        <span>Token #{id} · Preview</span>
        <div>
          <button disabled={id <= 1} aria-label="Previous token" onClick={() => setIndex(id - 1)}>←</button>
          <button disabled={id >= cap} aria-label="Next token" onClick={() => setIndex(id + 1)}>→</button>
        </div>
      </div>
      Collectors get a numbered token now. When you publish, your work appears on that same token.
    </figcaption>}
  </figure>
}

function supply(d: Fields) {
  if (+d.limit > 0) return `Up to ${d.limit} early sales. At most ${+d.limit + Number(d.reserve || 0)} tokens can exist at once.`
  return "There’s no early limit. The supply limit is the number sold early" +
    (+d.reserve > 0 ? " plus " + d.reserve + " for later sales." : ".")
}

function CollectorView({ draft, artist }: { draft: Draft; artist: string }) {
  const d = draft.fields
  const { unit, total, fee, advance, locked, floor } = calculate(d)
  return <div className={styles.spread}>
    <article className={styles.article}>
      <h2>{d.title || "Untitled"}</h2>
      <p className={styles.by}>by {artist}</p>
      {d.work && <p className={styles.lede}>{d.work}</p>}
      {d.purpose && <><h3>What the funding covers</h3><p>{d.purpose}</p></>}
      {d.notes && <p>{d.notes}</p>}
      <SelectedWorks works={draft.works} />
    </article>
    <aside className={styles.sale}>
      <Card title={d.title} artist={artist} limit={d.limit} preview />
      <div className={styles.amount}><Amount wei={unit} /></div>
      <p>{d.minimum} early {d.minimum === "1" ? "sale" : "sales"} needed in {days(d.duration)} to raise {eth(total)}.</p>
      <p>{supply(d)} Any later sale must be priced at {eth(floor)} or more.</p>
      {+d.wallet > 0 && <p>Limit of {d.wallet} per wallet across all primary sales.</p>}
      {+d.royalty > 0 && <p>Requested resale royalty of {d.royalty}%.</p>}
      <details open><summary>What do I get?</summary>
        <p>A numbered token. When the artist publishes the work, it appears on your token. Delivery depends on the artist.</p>
      </details>
      <details><summary>Where does my money go?</summary>
        <p>After successful settlement, the artist can claim {eth(advance)} per token. PND receives {eth(fee)}. Up to {eth(locked)} is released over {days(d.stream)}.</p>
      </details>
      <details><summary>Can I get my money back?</summary>
        <p>If the sale falls short, you can return your token for the full {eth(unit)} after settlement.</p>
        <p>Once funded, you can burn your token for its unreleased share. This starts at {eth(locked)} and falls to zero over {days(d.stream)}. If the artist marks the work complete, exits close within {EXIT_GRACE_DAYS} days, or sooner if the payout period ends first. Publishing is a separate step.</p>
      </details>
    </aside>
  </div>
}

function Payout({ fields: d }: { fields: Fields }) {
  const { count, total, advance, locked, fee, errors } = calculate(d)
  return <aside className={styles.payout}>
    <p>At the minimum</p>
    <div className={styles.amount}><Amount wei={total} /></div>
    {!!total && !errors.advance && !errors.stream && <>
      <div aria-hidden className={styles.bar}>
        <span style={{ width: d.advance + "%" }} />
        <span style={{ width: 100 - feePercent - Number(d.advance) + "%" }} />
      </div>
      <dl>
        <div><dt>Advance</dt><dd>{eth(advance * count)}</dd></div>
        <div><dt>Over {days(d.stream)}</dt><dd>{eth(locked * count)}</dd></div>
        <div><dt>PND fee · {feePercent}%</dt><dd>{eth(fee * count)}</dd></div>
        <div><dt>You could receive</dt><dd>{eth(total - fee * count)}</dd></div>
      </dl>
      <p>Assumes everyone keeps their token. Holders who leave take back their unreleased share.</p>
    </>}
  </aside>
}

export function ProjectEditor({ address, displayName }: { address: string; displayName: string }) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [incoming, setIncoming] = useState<Partial<Fields> | null>(null)
  const [preview, setPreview] = useState(false)
  const [status, setStatus] = useState("")
  const [allowSave, setAllowSave] = useState(true)
  const panel = useRef<HTMLDivElement>(null)
  const key = draftKey(address)

  useEffect(() => {
    let saved: Draft = { fields: { ...emptyDraft }, works: [] }
    try {
      saved = readDraft(localStorage.getItem(key))
    } catch {
      setAllowSave(false)
      setStatus("Couldn’t restore this draft. Changes won’t be saved.")
    }
    try {
      const idea = JSON.parse(sessionStorage.getItem(ideaKey(address)) || "null")
      if (idea) {
        const patch: Partial<Fields> = {}
        for (const field of ideaFields) {
          if (typeof idea[field] === "string" && idea[field] !== "") patch[field] = idea[field]
        }
        if (Object.keys(patch).length) setIncoming(patch)
      }
    } catch { /* The editor still works with session storage disabled. */ }
    setDraft(saved)
  }, [address, key])

  useEffect(() => {
    if (!draft || !allowSave) return
    try {
      localStorage.setItem(key, JSON.stringify(draft))
      setStatus("Saved on this device")
    } catch {
      setStatus("Browser storage unavailable. Edits only last in this tab.")
    }
  }, [draft, key, allowSave])

  const conflict = draft && incoming && ideaFields.some(field => incoming[field] !== undefined &&
    draft.fields[field] !== emptyDraft[field] && incoming[field] !== draft.fields[field])
  useEffect(() => {
    if (!draft || !incoming || conflict) return
    setDraft({ ...draft, fields: { ...draft.fields, ...incoming } })
    setIncoming(null)
    sessionStorage.removeItem(ideaKey(address))
  }, [draft, incoming, conflict, address])

  if (!draft) return <p role="status">Opening your draft…</p>
  const d = draft.fields
  const { errors, total } = calculate(d)
  const invalid = Object.keys(errors) as Field[]
  function update(field: Field, value: string) {
    setDraft(prev => prev && { ...prev, fields: { ...prev.fields, [field]: value } })
  }

  function number(field: Field, label: string, suffix = "", placeholder = "") {
    const decimal = ["advance", "price", "floor", "royalty"].includes(field)
    return <div>
      <label className={styles.setting}>
        <span>{label}</span>
        <span><input inputMode={decimal ? "decimal" : "numeric"} value={d[field]} placeholder={placeholder}
          id={"tbd-" + field} aria-label={label} aria-invalid={!!errors[field]}
          aria-describedby={errors[field] ? "error-" + field : undefined}
          maxLength={decimal ? 26 : 7} onChange={e => update(field, e.target.value)} />
          {suffix && <small>{suffix}</small>}
        </span>
      </label>
      {errors[field] && <p className={styles.error} id={"error-" + field}>{errors[field]}</p>}
    </div>
  }

  function togglePreview() {
    if (invalid.length) {
      const input = document.getElementById("tbd-" + invalid[0])
      const group = input?.closest("details")
      if (group) group.open = true
      input?.focus()
      return
    }
    setPreview(!preview)
    panel.current?.scrollIntoView({ block: "start" })
  }

  function download() {
    const a = document.createElement("a")
    a.href = URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" }))
    a.download = "TBD draft.json"
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }

  return <div className={styles.editor} ref={panel}>
    <div className={styles.toolbar}>
      <Link href={studioToolHref(address)}>← My work</Link>
      <small role="status">{preview ? "Private preview" : status}</small>
      <button onClick={togglePreview}>{preview ? "Edit project" : "Collector preview ↗"}</button>
    </div>
    {conflict && <div className={styles.prompt}>
      <p>Use the new idea and numbers in your saved draft?</p>
      <button onClick={() => {
        setDraft({ ...draft, fields: { ...d, ...incoming } })
        sessionStorage.removeItem(ideaKey(address))
        setIncoming(null)
      }}>Use new idea</button>
      <button onClick={() => { sessionStorage.removeItem(ideaKey(address)); setIncoming(null) }}>Keep saved draft</button>
    </div>}
    {preview ? <CollectorView draft={draft} artist={displayName} /> : <>
      <div className={styles.spread}>
        <div>
          <textarea className={styles.title} aria-label="Project title" placeholder="Untitled" rows={1}
            maxLength={100} value={d.title} onChange={e => update("title", e.target.value.replace(/\n/g, " "))} />
          <p className={styles.by}>by {displayName}</p>
          {number("minimum", "Minimum early sales")}
          {number("price", "Price per token", "ETH")}
          <div className={styles.setting}>Funding goal <Amount wei={total} /></div>
          <label className={styles.text}>What are you making?
            <textarea rows={2} maxLength={180} placeholder="Describe the finished work" value={d.work} onChange={e => update("work", e.target.value)} />
          </label>
          <label className={styles.text}>What will the funding cover?
            <textarea rows={2} maxLength={180} placeholder="Time, equipment, travel, or production costs" value={d.purpose} onChange={e => update("purpose", e.target.value)} />
          </label>
          <label className={styles.text}>Additional details <small>Optional</small>
            <textarea rows={2} maxLength={4000} placeholder="What else should collectors know about the work or your timeline?" value={d.notes} onChange={e => update("notes", e.target.value)} />
          </label>
          <PreviousWork address={address} works={draft.works} onChange={works => setDraft({ ...draft, works })} />
        </div>
        <Card title={d.title} artist={displayName} limit={d.limit} />
      </div>
      <div className={styles.spread}>
        <div className={styles.terms}>
          <h2>Funding</h2>
          {number("duration", "Sale length", d.duration === "1" ? "day" : "days")}
          <p>One person can buy several tokens. Each sale counts toward the minimum. Sales can continue until the window closes or the early limit sells out.</p>
          <h3>Payout</h3>
          {number("advance", "Advance", "%")}
          {number("stream", "Release the rest over", d.stream === "1" ? "day" : "days")}
          <p>You can claim the advance after successful settlement. The remainder becomes available gradually. Marking the work complete can shorten this period.</p>
          <details>
            <summary>Supply and later sales</summary>
            {number("limit", "Early sale limit", "", "No limit")}
            {number("reserve", "Additional tokens for later", "", "0")}
            {number("floor", "Minimum later price", "ETH", d.price)}
            {!errors.limit && !errors.reserve && <p>{supply(d)} Unused slots and tokens given up by holders can be offered again.</p>}
            {number("wallet", "Limit per wallet", "", "No limit")}
            <p>Applies across all primary mints to that wallet.</p>
            {number("royalty", "Resale royalty", "%", "0")}
            <p>Marketplaces decide whether to honor it.</p>
          </details>
        </div>
        <Payout fields={d} />
      </div>
    </>}
    <div className={styles.bottom}>
      <button className={styles.link} onClick={download}>Download draft</button>
      <button className={styles.primary} onClick={togglePreview}>{preview ? "Edit project" : "Collector preview →"}</button>
    </div>
  </div>
}
