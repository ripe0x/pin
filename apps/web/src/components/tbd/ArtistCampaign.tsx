"use client"

import { durationText, tickSeconds, graceSeconds } from "@/lib/tbd-time"
import { useEffect,useRef, useState, type ReactNode } from "react"
import { formatEther, parseEther, zeroAddress } from "viem"
import { type Change, type Project } from "@/lib/tbd-artist"
import { calculate, eth } from "@/lib/tbd-draft"
import { campaignMedia } from "@/lib/tbd-campaign"
import { mediaUrl } from "@/lib/tbd-collector"
import { PinataProvider } from "@/lib/pinning/pinata"
import { CampaignPage, compact, type Note } from "./CampaignPage"
import gallery from "../discovery/pages.module.css"
import { summarize,type Ledger } from "@/lib/tbd-activity"
import {Update} from "./Activity"
import s from "./artist.module.css"

type Panel = Change["kind"] | "home" | "settings"
const actions = {
  note: "Post update", setProject: "Save details", setArtwork: "Publish artwork", claim: "Claim funds",
  complete: "Mark complete", activate: "Start sale", finalize: "Finalize funding", lockArtwork: "Lock artwork",
  freezeRenderer: "Freeze renderer", openPublic: "Open public sale", setPublicPrice: "Update price",
  setPayout: "Change payout address", transferArtist: "Transfer artist control", acceptArtist: "Accept artist control",
}

export function ArtistCampaign({ campaign: c, artist, notes, claimed, onChange, onView, notice, disabled, incoming,
  previewImage, studio, ledger, uploadFile, hideSwitch }: {
  campaign: Project; artist: string; notes: Note[]; claimed?: bigint
  onChange: (change: Change) => Promise<void>; onView: () => void; notice?: ReactNode
  ledger?:Ledger;uploadFile?:(file:File)=>Promise<string>
  disabled?: boolean; incoming?: boolean; previewImage?: string; studio: string; hideSwitch?: boolean
}) {
  const { fields: d, management: m, sale } = c
  const { floor, count, total } = calculate(d)
  const [panel, setPanel] = useState<Panel>("home")
  const [text, setText] = useState("")
  const [image, setImage] = useState("")
  const [extra, setExtra] = useState("")
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const [shared, setShared] = useState(false)
  const [live,setLive]=useState(false)
  const [review,setReview]=useState(false)
  useEffect(()=>{try{if(sessionStorage.getItem("tbd:live")===c.project.toLowerCase()){setLive(true);sessionStorage.removeItem("tbd:live")}}catch{}},[c.project])
  const totals=ledger&&summarize(ledger.events,Number(count))
  const [file, setFile] = useState<File>()
  const [key, setKey] = useState("")
  const guard = useRef(false)
  const inactive = sale.phase === "inactive"
  const failed = sale.phase === "failed"
  const funded = sale.phase === "streaming" || sale.phase === "ended"
  const published = !!(c.artwork || c.animation)
  const deadline = Math.min(sale.streamEnd, sale.now + (sale.grace ?? graceSeconds))
  const home = panel === "home"
  const editing = panel === "setArtwork"
  const pending = c.pending || campaignMedia(d, artist).image
  const wallet = m.payout === zeroAddress ? c.address : m.payout
  const remainder = sale.refund * m.liveEarly
  const settings = panel === "settings"
  const finalizeLabel = sale.sold >= count ? actions.finalize : "Enable refunds"

  function open(next: Panel) {
    setText(next === "setProject" ? d.description : next === "setPublicPrice" ? formatEther(sale.publicPrice)
      : next === "openPublic" ? formatEther(floor) : "")
    setImage(next === "setArtwork" ? c.artwork : "")
    setExtra(next === "setArtwork" ? c.animation : "")
    setFile(undefined)
    setKey("")
    setError("")
    setReview(false)
    setPanel(next)
  }

  async function share() {
    const url = location.origin + location.pathname+(previewImage?"?view=collector":"")
    try {
      if (navigator.share) await navigator.share({ url, title: d.title })
      else {
        await navigator.clipboard.writeText(url)
        setShared(true)
        setTimeout(() => setShared(false), 2200)
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") setError("Copy the campaign address from your browser.")
    }
  }

  async function upload() {
    if (!file || guard.current) return
    guard.current = true
    setBusy("Uploading…")
    setError("")
    try {
      if(!key.trim()&&uploadFile){
        const url=await uploadFile(file)
        if(panel==="note")setExtra(url);else setImage(url)
        setFile(undefined);return
      }
      const { cid } = await new PinataProvider(key.trim()).uploadFile(file, file.name)
      if(panel==="note")setExtra("ipfs://"+cid);else setImage("ipfs://" + cid)
      setKey("")
      setFile(undefined)
    } catch (e) { setError(previewImage&&e instanceof Error?e.message:"Upload unavailable. Try a smaller image, your own Pinata account, or a hosted URL.") }
    finally { guard.current = false; setBusy("") }
  }

  async function run(action: Change) {
    if (guard.current || disabled) return
    guard.current = true
    setBusy("Confirming…")
    setError("")
    try {
      await onChange(action)
      open(action.kind === "lockArtwork" && !m.frozen ? "freezeRenderer" : "home")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t confirm the action.")
    } finally { setBusy(""); guard.current = false }
  }

  function submit() {
    if((editing||panel==="note")&&!review){
      if(file)return setError("Upload your selected image first.")
      if(editing?!mediaUrl(image,true):!text.trim())return setError(editing?"Choose an image first.":"Write an update first.")
      setError("");setReview(true);return
    }
    switch (panel) {
      case "note": return run({ kind: panel, text, media: extra.trim() })
      case "setArtwork": return run({ kind: panel, image: image.trim(), animation: extra.trim() })
      case "setProject": return run({ kind: panel, description: text.trim(), pending, credit: artist })
      case "openPublic": case "setPublicPrice":
        if (!/^\d{1,7}(\.\d{1,18})?$/.test(text) || parseEther(text) < floor)
          return setError("Enter a price of at least " + eth(floor) + ".")
        return run({ kind: panel, price: parseEther(text) })
      case "setPayout": case "transferArtist": return run({ kind: panel, address: text.trim() })
      case "home": case "settings": return
      default: return run({ kind: panel })
    }
  }

  function button(label: string, click: () => void, value?: string, primary = true) {
    return <button type="button" disabled={!!busy || disabled} className={primary ? gallery.prime : s.link} onClick={click}>
      {label}{value && <span>{value}</span>}
    </button>
  }
  const salePanel = sale.publicOpen ? "setPublicPrice" : "openPublic"
  const saleLabel = sale.publicOpen ? "Change price" : "Open public sale"
  const claim = m.available > 0n && button("Claim "+compact(m.available), () => run({kind:"claim"}), undefined, false)
  const links = <div className={s.links}>
    {!inactive && button("Post update", () => open("note"), undefined, false)}
    {funded && published && !m.locked && button("Update artwork", () => open("setArtwork"), undefined, false)}

    {funded && (sale.capacity > 0n || sale.publicOpen) && button(saleLabel, () => open(salePanel), undefined, false)}
    {button("Settings", () => open("settings"), undefined, false)}
  </div>
  const main = <div className={s.panel}>
    {home && (incoming ? <>
      <p>You’ve been invited to manage this campaign. The payout address stays the same.</p>
      {button("Review transfer", () => open("acceptArtist"))}
    </> : <>
      {live&&sale.phase==="open"&&<p role="status">Your campaign is live.</p>}
      {inactive ? <>
        <p>{d.minimum} copies at {eth(calculate(d).unit)} · {durationText(+d.duration*(sale.scale ?? tickSeconds))}</p>
        {(c.mount ? c.mount.ready : c.pending) ? button("Start sale", () => open("activate")) : button("Finish setup", () => open("setProject"))}
      </> : sale.phase === "closed" ? button(finalizeLabel, () => open("finalize"))
        : failed ? <p>Collectors can now return their tokens for a full refund.</p>
        : !funded ? button(shared ? "Link copied" : "Share campaign", share)
        : <>
          {!published&&!m.locked?button("Add artwork",()=>open("setArtwork")):published&&!sale.completed?button("Mark complete",()=>open("complete")):null}
          <dl className={s.money}>

            {totals&&totals.returns>0n&&<div><dt>Returned to collectors</dt><dd>{compact(totals.returns)}</dd></div>}
            {totals&&totals.fees>0n&&<div><dt>PND fee</dt><dd>{compact(totals.fees)}</dd></div>}
            <div><dt>Available to claim</dt><dd>{compact(m.available)}</dd></div>
            {claimed !== undefined && <div><dt>Previously claimed</dt><dd>{compact(claimed)}</dd></div>}
            <div><dt>Still releasing</dt><dd>{compact(remainder)}</dd></div>
            {sale.phase === "streaming" && <div><dt>Refunds close</dt><dd>{new Date(sale.streamEnd * 1000).toUTCString()}</dd></div>}
            {sale.publicOpen && <div><dt>Public sale · {String(sale.capacity)} left</dt><dd>{eth(sale.publicPrice)}</dd></div>}
          </dl>
          {claimed!==undefined&&<div className={s.bar} aria-hidden>{[claimed,m.available,remainder,totals?.fees||0n].map((n,i)=><i key={i} style={{flex:Number(n)}}/>)}</div>}
          {claim && <>{claim}<small title={wallet}>To {wallet.slice(0,8)}…{wallet.slice(-6)} · <button className={s.link} onClick={() => open("setPayout")}>View payout address</button></small></>}
        </>}
      {links}
    </>)}
    {settings && <div className={s.options}>
      {!m.locked && button("Edit description", () => open("setProject"), undefined, false)}
      {button("Payout address", () => open("setPayout"), undefined, false)}
      {button("Transfer artist control", () => open("transferArtist"), undefined, false)}
      {published && (!m.locked || !m.frozen) && button(m.locked ? "Finish locking artwork" : "Lock artwork", () => open(m.locked ? "freezeRenderer" : "lockArtwork"), undefined, false)}
      {m.locked && m.frozen && <p>Artwork and renderer locked</p>}
      <p>Funding goal {eth(total)} · {d.minimum} copies at {eth(calculate(d).unit)}</p>
      <p>{d.advance}% advance · {durationText(+d.stream*(sale.scale ?? tickSeconds))} · Minimum later price {eth(floor)}</p>
      {!previewImage && <a href={"https://sepolia.etherscan.io/address/" + c.project} target="_blank" rel="noreferrer">View contract ↗</a>}
    </div>}
    {!home && !settings && <div className={s.form}>
      <h2>{panel === "setProject" ? "Campaign details" : panel === "finalize" ? finalizeLabel : actions[panel]}</h2>
      {review?<>{panel==="note"?<Update entry={{at:sale.now,kind:"note",text,media:extra}}/>:<p>All {String(sale.cap-sale.capacity)} copies will show this artwork. Publishing keeps the current refund deadline.</p>}
        {panel==="note"&&<p>This update will be public and permanent.</p>}
        {button("Edit",()=>setReview(false),undefined,false)}</>:<>
      {(panel === "note" || panel === "setProject") && <>
        <label>{panel === "note" ? "Update" : "Description"}<textarea rows={5} maxLength={panel === "note" ? 2000 : 4364} value={text} onChange={e => setText(e.target.value)} /></label>
        {panel === "note" && <><label>Attachment URL (optional)<input value={extra} onChange={e => setExtra(e.target.value)} placeholder="ipfs:// or https://" /></label>
          <p>Updates are public and permanent.</p></>}
      </>}
      {editing && <>
        <label>Artwork URL<input value={image} onChange={e => setImage(e.target.value)} placeholder="ipfs:// or https://" /></label>
        {previewImage&&button("Use sample artwork",()=>setImage(previewImage),undefined,false)}
        <label>Animation or interactive URL (optional)<input value={extra} onChange={e => setExtra(e.target.value)} /></label>
        <p>This updates all {String(sale.cap - sale.capacity)} existing copies. You can revise the artwork later.</p>
      </>}
      {(editing||panel==="note")&&<>
        <label>Upload image<input type="file" accept="image/*" onChange={e=>setFile(e.target.files?.[0])}/></label>
        {file&&<>
          {!previewImage&&<details><summary>Use my Pinata account</summary><label>Pinata JWT<input type="password" autoComplete="off" value={key} onChange={e=>setKey(e.target.value)}/></label></details>}
          {button(previewImage?"Use image":"Upload to IPFS",upload,undefined,false)}
        </>}
      </>}
      </>}
      {panel === "activate" && <p>The sale starts immediately and runs for {durationText(+d.duration*(sale.scale ?? tickSeconds))}. Payouts go to {wallet}.</p>}
      {panel === "finalize" && <p>{sale.sold >= count ? "Start the payout schedule and make the advance available." : "Each holder can return their copy for the full purchase price."}</p>}
      {panel === "complete" && <p>{deadline < sale.streamEnd ? "Refunds currently close "+new Date(sale.streamEnd*1000).toUTCString()+". "+compact(remainder)+" remains in the stream. This moves the deadline to approximately " + new Date(deadline * 1000).toUTCString() + ". Any remaining balance becomes claimable then." : "The current payout schedule stays the same."} This can’t be undone. Your artwork stays {m.locked ? "locked" : "editable"}.</p>}
      {(panel === "openPublic" || panel === "setPublicPrice") && <>
        <label>Price per copy in ETH<input inputMode="decimal" value={text} onChange={e=>setText(e.target.value)} /></label>
        <p>{String(sale.capacity)} copies available · Minimum {eth(floor)}</p>
        {panel === "openPublic" && <p>Once opened, this sale can’t be closed. Returned copies can no longer be collected at the original early terms. Early refund rights stay in place.</p>}
      </>}
      {panel === "setPayout" && <p>Current payout address<br/>{wallet}</p>}
      {panel === "transferArtist" && <>
        <p>The new artist must accept control. This won’t change the payout address.</p>
        {m.pendingArtist !== zeroAddress && <><p>Pending · {m.pendingArtist}</p>
          {button("Cancel transfer", () => run({kind:"transferArtist",address:zeroAddress}), undefined, false)}</>}
      </>}
      {(panel === "setPayout" || panel === "transferArtist") && <label>New {panel === "setPayout" ? "payout" : "artist"} address<input value={text} placeholder="0x…" onChange={e=>setText(e.target.value)} /></label>}
      {panel === "acceptArtist" && <p>You’ll control the artwork and future sales. The current payout address is {wallet}.</p>}
      {panel === "lockArtwork" && <p>This permanently prevents edits to the artwork and description. {m.frozen ? "" : "Next, freeze the renderer in a second transaction."} Media hosted at a web address can still change.</p>}
      {panel === "freezeRenderer" && <p>This permanently fixes which contract supplies the artwork. Once confirmed, neither lock can be undone.</p>}
      {button(!review&&(panel==="note"||editing)?"Review":panel === "finalize" ? finalizeLabel : actions[panel], submit)}
    </div>}
    {!home && <button className={s.link} disabled={!!busy} onClick={() => open("home")}>{settings ? "Done" : "Cancel"}</button>}
    {busy && <p role="status">{busy}</p>}
    {error && <p role="alert">{error}</p>}
    {notice}
    <div className={s.footer}><a href={studio}>← TBD campaigns</a>
      {!hideSwitch && <button onClick={onView} disabled={!!busy}>View as collector</button>}</div>
  </div>
  return <CampaignPage fields={d} artist={artist} address={c.address}
    image={editing && mediaUrl(image,true) ? image : c.artwork || pending} animation={editing ? extra : c.animation}
    description={d.description} live={sale} published={published||(editing&&!!mediaUrl(image,true))} editing={!home}
    management={main} ledger={ledger} notes={notes} share={funded && home && <button onClick={share}>{shared ? "Copied" : "Share"}</button>} />
}
