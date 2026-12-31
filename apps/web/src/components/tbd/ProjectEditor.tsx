"use client"

import { WalletButton } from "@/components/WalletButton"
import { type RefObject, useEffect, useMemo, useRef, useState } from "react"
import { CampaignLaunch } from "./CampaignLaunch"
import { PreviousWork } from "./PreviousWork"
import { numberKeys } from "./numberKeys"
import {
  calculate, conflictsWithDraft, connectDraft, draftKey, emptyDraft, eth, EXIT_GRACE_DAYS, FEE_BPS, ideaFields, ideaKey,
  readDraft, type Draft, type Field, type Fields, type NumericField,
} from "@/lib/tbd-draft"
import { Amount } from "./Amount"
import { tokenPreview } from "./token-preview"
import gallery from "../discovery/pages.module.css"
import styles from "./tbd.module.css"

const days = (value: string) => value + (value === "1" ? " day" : " days")
const feePercent = Number(FEE_BPS) / 100
const savedMessage = "Saved on this device"

function newSeed(previous: string) {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0]
  return String(String(seed) === previous ? (seed + 1) >>> 0 : seed)
}

function Card({ title, artist, seed }: { title: string; artist: string; seed: string }) {
  const src = useMemo(() => {
    const svg = tokenPreview(title.trim() || "Untitled", artist, "0", Number(seed))
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
  }, [title, artist, seed])

  return <figure className={styles.card}>
    <img width={400} height={520} alt={`${title || "Untitled"} by ${artist}`} src={src} />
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
      <Card title={d.title} artist={artist} seed={d.mountSeed} />
    </header>
    <dl className={styles.facts}>
      <div><dt>Funding goal</dt><dd><Amount wei={total} /></dd></div>
      <div><dt>Price per token</dt><dd>{eth(unit)}</dd></div>
      <div><dt>Minimum sales</dt><dd>{d.minimum}</dd></div>
      <div><dt>Sale length</dt><dd>{days(d.duration)}</dd></div>
    </dl>
    <section className={styles.sale}>
      {d.purpose && <><h3>What this makes possible</h3><p>{d.purpose}</p></>}
      {d.notes && <p>{d.notes}</p>}
      <details open><summary>What do I get?</summary>
        <p>You get a numbered token now. The finished work appears on it when the artist publishes. Delivery isn’t guaranteed.</p>
      </details>
      <details><summary>Supply and later sales</summary>
        <p>{supply(d)} Any later sale must be priced at {eth(floor)} or more.</p>
        {+d.wallet > 0 && <p>Limit of {d.wallet} per wallet across all primary sales.</p>}
        {+d.royalty > 0 && <p>Requested resale royalty of {d.royalty}%.</p>}
      </details>
      <details><summary>Where does my money go?</summary>
        <p>Per token, the artist can claim {eth(advance)} when the funded sale settles and up to {eth(locked)} over {days(d.stream)}. PND receives {eth(fee)}.</p>
      </details>
      <details><summary>Can I get my money back?</summary>
        <p>If the sale falls short, you can return your token for the full {eth(unit)} after settlement.</p>
        <p>After funding, you can burn your token for its unreleased balance. It starts at {eth(locked)} and falls to zero over {days(d.stream)}.</p>
        <p>Exits close when that period ends or {EXIT_GRACE_DAYS} days after the artist marks the work complete, whichever comes first. The artist can mark it complete before publishing.</p>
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
        <div><dt>Maximum at goal</dt><dd>{eth(total - fee * count)}</dd></div>
      </dl>
      <p>Collectors who exit take back their unreleased balance.</p>
    </>}
  </div>
}

export function ProjectEditor({ address, displayName, guest, reviewing, setPreview }: {
  reviewing: boolean
  setPreview: (value: boolean) => void
  address: string
  displayName: string
  guest: RefObject<Draft | null>
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [incoming, setIncoming] = useState<{ kind: "guest" | "idea"; draft: Draft } | null>(null)
  const preview = reviewing && !incoming
  const [status, setStatus] = useState("")
  const [allowSave, setAllowSave] = useState(true)
  const edited = useRef(false)
  const tokenDialog = useRef<HTMLDialogElement>(null)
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
    try {
      const raw = sessionStorage.getItem(ideaKey("landing")) ?? sessionStorage.getItem(ideaKey(address))
      const idea = JSON.parse(raw || "null")
      if (idea) {
        for (const field of ideaFields) {
          if (typeof idea[field] === "string" && idea[field] !== "") patch = { ...patch, [field]: idea[field] }
        }
      }
    } catch { /* Drafting works even when session storage is disabled. */ }
    if (!saved.fields.mountSeed) saved.fields.mountSeed = newSeed("")
    if (Object.keys(patch).length) {
      const idea = { fields: { ...saved.fields, ...patch } }
      const conflict = conflictsWithDraft(saved.fields, patch)
      if (conflict) setIncoming({ kind: "idea", draft: idea })
      setDraft(conflict ? saved : idea)
    } else {
      const { draft, choice } = connectDraft(saved, address === "guest" ? null : guest.current)
      if (choice) setIncoming({ kind: "guest", draft: choice })
      setDraft(draft)
    }
  }, [address, key, guest])

  useEffect(() => {
    if (incoming) {
      panel.current?.scrollIntoView({ block: "start" })
      return
    }
    if (!draft) return
    const transferring = address !== "guest" && guest.current === draft
    guest.current = address === "guest" ? draft : null
    if (!allowSave) return
    const serialized = JSON.stringify(draft)
    try {
      localStorage.setItem(key, serialized)
      setStatus("")
    } catch {
      setStatus("Browser storage unavailable. Edits only last in this tab.")
      return
    }
    try {
      // Only consume the guest copy we saved, never newer work in another tab.
      if (transferring && localStorage.getItem(draftKey("guest")) === serialized) {
        localStorage.removeItem(draftKey("guest"))
      }
      sessionStorage.removeItem(ideaKey("landing"))
      sessionStorage.removeItem(ideaKey(address))
    } catch { /* Already saved locally. */ }
    if (!edited.current) return
    const show = window.setTimeout(() => setStatus(savedMessage), 450)
    const hide = window.setTimeout(() => setStatus(""), 2400)
    return () => { window.clearTimeout(show); window.clearTimeout(hide) }
  }, [draft, key, allowSave, address, guest, incoming])

  // Older browsers lack field-sizing. Keep the entire title and prose visible.
  useEffect(() => {
    const root = panel.current
    if (!root || preview || CSS.supports("field-sizing", "content")) return
    const resize = () => root.querySelectorAll("textarea").forEach(field => {
      field.style.height = "auto"
      field.style.height = (field.scrollHeight + 1) + "px"
    })
    resize()
    window.addEventListener("resize", resize)
    return () => window.removeEventListener("resize", resize)
  }, [draft, preview])

  if (!draft) return <p role="status">Opening your draft…</p>
  const d = draft.fields
  const { errors, total } = calculate(d)
  const invalid = Object.keys(errors) as Field[]
  function update(field: Field, value: string) {
    edited.current = true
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
    if (!preview && invalid.length) {
      const input = document.getElementById("tbd-" + invalid[0])
      const group = input?.closest("details")
      if (group) group.open = true
      input?.focus()
      return
    }
    setPreview(!preview)
    window.scrollTo(0, 0)
  }

  const token = <>
    <Card title={d.title} artist={displayName} seed={d.mountSeed} />
    <button type="button" className={styles.shuffle} disabled={!!incoming} onClick={() => update("mountSeed", newSeed(d.mountSeed))}>New layout</button>
  </>

  return <div className={preview ? styles.review : `${gallery.split} ${styles.workspace}`}>
    {!preview && <aside className={`${gallery.showpiece} ${styles.token}`} aria-label="Token preview">{token}</aside>}
    <div className={styles.editor} ref={panel}>
      {preview ? <CampaignLaunch fields={d} artist={displayName} back={togglePreview} /> : (
        <header className={styles.toolbar}>
          <h1>Create</h1>
          <WalletButton className={styles.connect} />
        </header>
      )}
      {status && status !== savedMessage && <p className={styles.error} role="alert">{status}</p>}
      {incoming && <div className={styles.prompt}>
        <p>{incoming.kind === "guest"
          ? "This wallet has a saved draft. Replace it with the form you just edited?"
          : "Update your saved draft with this idea?"}</p>
        <button onClick={() => {
          setDraft(incoming.draft)
          setIncoming(null)
        }}>{incoming.kind === "guest" ? "Replace saved draft" : "Use new idea"}</button>
        <button onClick={() => setIncoming(null)}>Keep saved draft</button>
      </div>}
      {preview ? <CollectorView draft={draft} artist={displayName} address={address} /> : <>
        <fieldset disabled={!!incoming} className={styles.draft}>
          <div className={styles.heading}>
            <div className={styles.titleLabel}>
              <label htmlFor="tbd-title">Project title</label>
              <button type="button" className={styles.showToken} onClick={() => tokenDialog.current?.showModal()}>View token</button>
            </div>
            <textarea id="tbd-title" className={styles.title} aria-label="Project title" placeholder="Untitled" rows={1}
              maxLength={100} value={d.title} onChange={e => update("title", e.target.value.replace(/\n/g, " "))} />
          </div>
          <dialog ref={tokenDialog} className={styles.tokenDialog} aria-label="Token preview">
            <button type="button" className={styles.close} onClick={() => tokenDialog.current?.close()}>Close</button>
            {token}
          </dialog>
          <div className={styles.story}>
            <label className={styles.text}>What are you making?
              <textarea rows={1} maxLength={180} value={d.work} onChange={e => update("work", e.target.value)} />
            </label>
            <label className={styles.text}>What would this make possible?
              <textarea rows={1} maxLength={180} value={d.purpose} onChange={e => update("purpose", e.target.value)} />
            </label>
            <label className={styles.text}>Additional details <small>Optional</small>
              <textarea rows={1} maxLength={4000} value={d.notes} onChange={e => update("notes", e.target.value)} />
            </label>
          </div>
          <section className={styles.terms} aria-label="Funding">
            <h2>Funding goal</h2>
            <div className={styles.amount}><Amount wei={total} /></div>
            {number("minimum", "Minimum sales")}
            {number("price", "Price per token", "ETH")}
            {number("duration", "Sale length", d.duration === "1" ? "day" : "days")}
            <details>
              <summary>Payout {errors.advance || errors.stream ? "settings" : `· ${d.advance}% advance, balance over ${days(d.stream)}`}</summary>
              {number("advance", "Advance", "%")}
              {number("stream", "Release the rest over", d.stream === "1" ? "day" : "days")}
              <p>Marking the work complete can shorten the payout period.</p>
              <Payout fields={d} />
            </details>
            <details>
              <summary>Supply and later sales</summary>
              {number("limit", "Early sale limit", "", "No limit")}
              {number("reserve", "Additional tokens for later", "", "0")}
              {number("floor", "Minimum later price", "ETH", d.price)}
              {!errors.limit && !errors.reserve && <p>{supply(d)} Unused slots and tokens given up by holders can be offered again.</p>}
              {number("wallet", "Wallet limit across sales", "", "No limit")}
              {number("royalty", "Resale royalty", "%", "0")}
              <p>Marketplaces decide whether to honor it.</p>
            </details>
          </section>
          <div className={styles.finish}>
            <button type="button" className={styles.primary} onClick={togglePreview}>Review &amp; create <span aria-hidden>→</span></button>
          </div>
        </fieldset>
        <small className={styles.saved} role="status">{status === savedMessage ? status : ""}</small>
      </>}
    </div>
  </div>
}
