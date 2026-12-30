"use client"

import Link from "next/link"
import { WalletButton } from "@/components/WalletButton"
import { HowItWorks } from "./HowItWorks"
import { type RefObject, useEffect, useMemo, useRef, useState } from "react"
import { PreviousWork } from "./PreviousWork"
import { numberKeys } from "./numberKeys"
import {
  calculate, draftKey, emptyDraft, eth, EXIT_GRACE_DAYS, FEE_BPS, ideaFields, ideaKey,
  readDraft, type Draft, type Field, type Fields, type NumericField,
} from "@/lib/tbd-draft"
import { Amount } from "./Amount"
import { tokenPreview } from "./token-preview"
import styles from "./tbd.module.css"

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
    </figcaption>}
  </figure>
}

function supply(d: Fields) {
  if (+d.limit > 0) return `Up to ${d.limit} early sales. At most ${+d.limit + Number(d.reserve || 0)} tokens can exist at once.`
  return "There’s no early limit. The supply limit is the number sold early" +
    (+d.reserve > 0 ? " plus " + d.reserve + " for later sales." : ".")
}

function CollectorView({ draft, artist, address }: { draft: Draft; artist: string; address: string }) {
  const d = draft.fields
  const { unit, total, fee, advance, locked, floor } = calculate(d)
  return <article className={styles.article}>
    <header className={styles.hero}>
      <div>
        <h2>{d.title || "Untitled"}</h2>
        <p className={styles.by}>by {artist}</p>
        {d.work && <p className={styles.lede}>{d.work}</p>}
      </div>
      <Card title={d.title} artist={artist} limit={d.limit} preview />
    </header>
    <dl className={styles.facts}>
      <div><dt>Funding goal</dt><dd><Amount wei={total} /></dd></div>
      <div><dt>Price per token</dt><dd>{eth(unit)}</dd></div>
      <div><dt>Minimum sales</dt><dd>{d.minimum}</dd></div>
      <div><dt>Sale length</dt><dd>{days(d.duration)}</dd></div>
    </dl>
    <section className={styles.sale}>
      {d.purpose && <><h3>What the funding covers</h3><p>{d.purpose}</p></>}
      {d.notes && <p>{d.notes}</p>}
      <h3>How the sale works</h3>
      <p>The project is funded if at least {d.minimum} {d.minimum === "1" ? "token sells" : "tokens sell"} in {days(d.duration)}.</p>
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
    </section>
    {address !== "guest" && <PreviousWork address={address} />}
  </article>
}

function Payout({ fields: d }: { fields: Fields }) {
  const { count, total, advance, locked, fee, errors } = calculate(d)
  return <div className={styles.payout}>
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
  </div>
}

export function ProjectEditor({ address, displayName, guest }: {
  address: string
  displayName: string
  guest: RefObject<Draft | null>
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [incoming, setIncoming] = useState<Partial<Fields> | null>(null)
  const [preview, setPreview] = useState(false)
  const [status, setStatus] = useState("")
  const [allowSave, setAllowSave] = useState(true)
  const panel = useRef<HTMLDivElement>(null)
  const key = draftKey(address)

  useEffect(() => {
    let saved: Draft = { fields: { ...emptyDraft } }
    try {
      saved = readDraft(localStorage.getItem(key))
    } catch {
      setAllowSave(false)
      setStatus("Couldn’t restore this draft. Changes won’t be saved.")
    }
    let patch: Partial<Fields> = {}
    if (address !== "guest" && guest.current) {
      const fields = guest.current.fields
      if (Object.keys(fields).some(k => fields[k as Field] !== emptyDraft[k as Field])) {
        patch = fields
      }
    }
    try {
      const raw = sessionStorage.getItem(ideaKey("landing")) ?? sessionStorage.getItem(ideaKey(address))
      const idea = JSON.parse(raw || "null")
      if (idea) {
        for (const field of ideaFields) {
          if (typeof idea[field] === "string" && idea[field] !== "") patch = { ...patch, [field]: idea[field] }
        }
      }
    } catch { /* Drafting works even when session storage is disabled. */ }
    const conflict = (Object.keys(patch) as Field[]).some(field =>
      saved.fields[field] !== emptyDraft[field] && saved.fields[field] !== patch[field])
    if (conflict) setIncoming(patch)
    setDraft(conflict ? saved : { fields: { ...saved.fields, ...patch } })
  }, [address, key, guest])

  useEffect(() => {
    if (!draft || incoming) return
    guest.current = address === "guest" ? draft : null
    if (!allowSave) return
    try {
      localStorage.setItem(key, JSON.stringify(draft))
      setStatus("Saved on this device")
    } catch {
      setStatus("Browser storage unavailable. Edits only last in this tab.")
      return
    }
    try {
      sessionStorage.removeItem(ideaKey("landing"))
      sessionStorage.removeItem(ideaKey(address))
    } catch { /* Already saved locally. */ }
  }, [draft, key, allowSave, address, guest, incoming])

  if (!draft) return <p role="status">Opening your draft…</p>
  const d = draft.fields
  const { errors, total } = calculate(d)
  const invalid = Object.keys(errors) as Field[]
  function update(field: Field, value: string) {
    setDraft(prev => prev && { ...prev, fields: { ...prev.fields, [field]: value } })
  }

  function number(field: NumericField, label: string, suffix = "", placeholder = "") {
    const decimal = ["advance", "price", "floor", "royalty"].includes(field)
    return <div>
      <label className={styles.setting}>
        <span>{label}</span>
        <span><input inputMode={decimal ? "decimal" : "numeric"} value={d[field]} placeholder={placeholder}
          id={"tbd-" + field} aria-label={label} aria-invalid={!!errors[field]}
          aria-describedby={errors[field] ? "error-" + field : undefined}
          aria-keyshortcuts="ArrowUp ArrowDown"
          onKeyDown={event => numberKeys(event, d, field, value => update(field, value))}
          maxLength={decimal ? 26 : 7} onChange={e => update(field, e.target.value)} />
          <small>{suffix}</small>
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

  return <div className={styles.editor} ref={panel}>
    <div className={styles.toolbar}>
      <div className={styles.identity}>
        <Link href="/tbd">TBD</Link>
        <span>{preview ? "Collector preview" : "Project draft"}</span>
      </div>
      <HowItWorks />
      <small role="status">{incoming ? "Choose a draft" : status}</small>
      <button type="button" className={styles.switchView} onClick={togglePreview} disabled={!!incoming}>
        {preview ? "← Back to editing" : "Collector preview →"}
      </button>
    </div>
    {incoming && <div className={styles.prompt}>
      <p>You already have a saved draft. Replace its matching fields with your new idea?</p>
      <button onClick={() => {
        setDraft({ fields: { ...d, ...incoming } })
        setIncoming(null)
      }}>Use new idea</button>
      <button onClick={() => setIncoming(null)}>Keep saved draft</button>
    </div>}
    {preview ? <CollectorView draft={draft} artist={displayName} address={address} /> : <>
      <fieldset disabled={!!incoming} className={styles.draft}>
        <div className={styles.heading}>
          <label htmlFor="tbd-title">Project title</label>
          <textarea id="tbd-title" className={styles.title} aria-label="Project title" placeholder="Untitled" rows={1}
            maxLength={100} value={d.title} onChange={e => update("title", e.target.value.replace(/\n/g, " "))} />
        </div>
        <section className={styles.terms} aria-label="Funding">
          <h2>Funding goal</h2>
          <div className={styles.amount}><Amount wei={total} /></div>
          {number("minimum", "Minimum early sales")}
          {number("price", "Price per token", "ETH")}
          {number("duration", "Sale length", d.duration === "1" ? "day" : "days")}
          <p>One person can buy several tokens. Each counts toward the goal.</p>
          <details>
            <summary>Payout {errors.advance || errors.stream ? "settings" : `· ${d.advance}% advance, balance over ${days(d.stream)}`}</summary>
            {number("advance", "Advance", "%")}
            {number("stream", "Release the rest over", d.stream === "1" ? "day" : "days")}
            <p>You can claim the advance after successful settlement. The remainder becomes available gradually. Marking the work complete can shorten this period.</p>
            <Payout fields={d} />
          </details>
          <details>
            <summary>Supply and later sales</summary>
            <p>Sales can continue until the window closes or the early limit sells out.</p>
            {number("limit", "Early sale limit", "", "No limit")}
            {number("reserve", "Additional tokens for later", "", "0")}
            {number("floor", "Minimum later price", "ETH", d.price)}
            {!errors.limit && !errors.reserve && <p>{supply(d)} Unused slots and tokens given up by holders can be offered again.</p>}
            {number("wallet", "Limit per wallet", "", "No limit")}
            <p>Applies across all primary mints to that wallet.</p>
            {number("royalty", "Resale royalty", "%", "0")}
            <p>Marketplaces decide whether to honor it.</p>
          </details>
        </section>
        <div className={styles.description}>
          <label className={styles.text}>What are you making?
            <textarea rows={2} maxLength={180} placeholder="Describe the finished work" value={d.work} onChange={e => update("work", e.target.value)} />
          </label>
          <label className={styles.text}>What will the funding cover?
            <textarea rows={2} maxLength={180} placeholder="Time, equipment, travel, or production costs" value={d.purpose} onChange={e => update("purpose", e.target.value)} />
          </label>
          <label className={styles.text}>Additional details <small>Optional</small>
            <textarea rows={2} maxLength={4000} placeholder="What else should collectors know about the work or your timeline?" value={d.notes} onChange={e => update("notes", e.target.value)} />
          </label>
        </div>
      </fieldset>
      <div className={styles.author}>
        <Card title={d.title} artist={displayName} limit={d.limit} />
        <div>
          <h2>{address === "guest" ? "Preview as the artist" : displayName}</h2>
          <p>{address === "guest"
            ? "Connect to show your artist name and previous work in the collector preview. You can keep editing without a wallet."
            : "Your artist name and previous work come from your PND profile."}</p>
          <WalletButton className={styles.connect} />
        </div>
      </div>
    </>}
  </div>
}
