"use client"

import { tickName } from "@/lib/tbd-time"
import { campaignMedia } from "@/lib/tbd-campaign"
import { type RefObject, useEffect, useMemo, useRef, useState } from "react"
import { CreateHeading, CreateLoading } from "./CreateHeading"
import { Review } from "./Review"
import { CampaignLaunch } from "./CampaignLaunch"
import { CampaignPage, days, supply } from "./CampaignPage"
import { numberKeys } from "./numberKeys"
import {
  calculate, conflictsWithDraft, connectDraft, draftKey, emptyDraft, eth, FEE_BPS, readIdea, ideaKey,
  readDraft, type Draft, type Field, type Fields, type NumericField,
} from "@/lib/tbd-draft"
import { Amount } from "./Amount"
import { tokenPreview } from "./token-preview"
import gallery from "../discovery/pages.module.css"
import styles from "./tbd.module.css"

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

export function ProjectEditor({ address, displayName, guest, reviewing, setPreview, titleSelected, resolvingName }: {
  titleSelected: RefObject<boolean>
  resolvingName: boolean
  reviewing: boolean
  setPreview: (value: boolean) => void
  address: string
  displayName: string
  guest: RefObject<Draft | null>
}) {
  const [cap,setCap]=useState<boolean>()
  const [reserved,setReserved]=useState<boolean>()
  const [missing,setMissing]=useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [incoming, setIncoming] = useState<{ kind: "guest" | "idea"; draft: Draft } | null>(null)
  const preview = reviewing && !incoming
  const [status, setStatus] = useState("")
  const [allowSave, setAllowSave] = useState(true)
  const edited = useRef(false)
  const titleInput = useRef<HTMLTextAreaElement>(null)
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
      patch = readIdea(raw)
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

  useEffect(() => {
    const field = titleInput.current
    if (!draft || incoming || !field || titleSelected.current) return
    titleSelected.current = true
    if (document.activeElement !== document.body && document.activeElement !== field) return
    field.focus({ preventScroll: true })
    field.select()
  }, [draft, incoming, titleSelected])

  if (!draft) return <CreateLoading />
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
    if(!preview&&!d.title.trim()){setMissing(true);titleInput.current?.focus();return}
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

  if (preview) return <>
    <Review fields={d}/>
    <div className={styles.review} ref={panel}>
      <CampaignLaunch resolvingName={resolvingName} fields={d} artist={displayName} back={togglePreview} />
      {status && status !== savedMessage && <p className={styles.error} role="alert">{status}</p>}
    </div>
    <CampaignPage fields={d} artist={displayName} address={address === "guest" ? undefined : address}
      {...campaignMedia(d, displayName)} />
  </>

  const token = <>
    <Card title={d.title} artist={displayName} seed={d.mountSeed} />
    <button type="button" className={styles.shuffle} disabled={!!incoming} onClick={() => update("mountSeed", newSeed(d.mountSeed))}>New layout</button>
  </>

  return <div className={`${gallery.split} ${styles.workspace}`}>
    <aside className={`${gallery.showpiece} ${styles.token}`} aria-label="Token preview">{token}</aside>
    <div className={styles.editor} ref={panel}>
      <CreateHeading />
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
      <fieldset disabled={!!incoming} className={styles.draft}>
        <div className={styles.heading}>
          <div className={styles.titleLabel}>
            <label htmlFor="tbd-title">Project title</label>
            <button type="button" className={styles.showToken} onClick={() => tokenDialog.current?.showModal()}>View token</button>
          </div>
          {missing&&!d.title.trim()&&<p role="alert">Enter a project title.</p>}
          <textarea ref={titleInput} id="tbd-title" className={styles.title} aria-label="Project title" placeholder="Untitled" rows={1}
            maxLength={100} value={d.title} onChange={e => update("title", e.target.value.replace(/\n/g, " "))} />
        </div>
        <dialog ref={tokenDialog} className={styles.tokenDialog} aria-label="Token preview">
          <button type="button" className={styles.close} onClick={() => tokenDialog.current?.close()}>Close</button>
          {token}
        </dialog>
        <label className={styles.text}>Description
          <textarea rows={4} placeholder="What are you making, and what will collectors receive?" maxLength={4364} value={d.description} onChange={e => update("description", e.target.value)} />
        </label>
        <section className={styles.terms} aria-label="Funding">
          <h2>Funding goal</h2>
          <div className={styles.amount}><Amount wei={total} /></div>
          {number("minimum", "Minimum sales")}
          {number("price", "Price per token", "ETH")}
          {number("duration", "Sale length", tickName + (d.duration === "1" ? "" : "s"))}
          <details>
            <summary>Payout {errors.advance || errors.stream ? "settings" : `· ${d.advance}% advance, balance over ${days(d.stream)}`}</summary>
            {number("advance", "Advance", "%")}
            {number("stream", "Release the rest over", tickName + (d.stream === "1" ? "" : "s"))}
            <p>Marking the work complete can shorten the payout period.</p>
            <Payout fields={d} />
          </details>
          {!errors.limit&&!errors.reserve&&<p className={styles.saved}>{supply(d)}</p>}
          <details>
            <summary>Edition size and later sales</summary>
            <label><input type="checkbox" checked={cap??!!Number(d.limit)} onChange={e=>{setCap(e.target.checked);update("limit",e.target.checked?d.minimum:"")}}/> Limit early copies</label>
            {(cap??!!Number(d.limit))&&number("limit", "Maximum early copies")}
            <label><input type="checkbox" checked={reserved??!!Number(d.reserve)} onChange={e=>{setReserved(e.target.checked);update("reserve",e.target.checked?"1":"")}}/> Reserve copies for later</label>
            {(reserved??!!Number(d.reserve))&&number("reserve", "Additional copies")}
            {number("floor", "Minimum later price", "ETH", d.price)}
            {!errors.limit && !errors.reserve && <p>Unused slots and tokens given up by holders can be offered again.</p>}
            </details>
          <details><summary>Advanced settings</summary>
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
    </div>
  </div>
}
