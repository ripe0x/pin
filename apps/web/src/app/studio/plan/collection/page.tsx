"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useAccount } from "wagmi"
import { formatEther, maxUint256 } from "viem"
import { addOriginals, backupZip } from "@/app/backups/archive"
import { Icon, Panel } from "@/components/artist-page/PageChrome"
import { downloadBlob } from "@/lib/homage/art"
import { studioToolHref } from "@/lib/studio-tools"
import { eth, publicAddress } from "../draft"
import { fragment, player, study } from "./study"
import "../plan.css"

type Preview = { file: File; url: string }
type Pin = { url: string; sample: number; width: number }

export default function PlanCollectionPage() {
  const { address } = useAccount()
  const [title, setTitle] = useState("Chromatic Fold")
  const [price, setPrice] = useState("0.1")
  const [cap, setCap] = useState("32")
  const [payout, setPayout] = useState("")
  const [referral, setReferral] = useState(false)
  const [sample, setSample] = useState(1)
  const [width, setWidth] = useState(45)
  const [playing, setPlaying] = useState(false)
  const [pin, setPin] = useState<Pin | null>(null)
  const [image, setImage] = useState<Preview | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [review, setReview] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<ReturnType<typeof study> | null>(null)
  const elapsed = useRef(0)

  useEffect(() => {
    if (image) return () => URL.revokeObjectURL(image.url)
    const target = canvas.current!
    try {
      const view = study(target, fragment)
      renderer.current = view
      setUnsupported(false)
      return () => {
        view.dispose()
        renderer.current = null
      }
    } catch {
      setUnsupported(true)
    }
  }, [image])

  useEffect(() => {
    const view = renderer.current
    if (!view || !canvas.current) return
    let frame = 0
    let previous = 0
    const paint = () => view.draw(elapsed.current, sample, width)
    function tick(now: number) {
      if (previous) elapsed.current += Math.min(now - previous, 100) / 1000
      previous = now
      paint()
      frame = requestAnimationFrame(tick)
    }
    const observer = new ResizeObserver(paint)
    observer.observe(canvas.current)
    paint()
    if (playing) frame = requestAnimationFrame(tick)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [image, width, sample, playing])

  async function importImage(file: File) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 32_000_000) {
      setError("Choose a JPEG, PNG or WebP up to 32 MB.")
      return
    }
    setBusy(true)
    setError("")
    const url = URL.createObjectURL(file)
    try {
      const original = new Image()
      original.src = url
      await original.decode()
      setImage({ file, url })
      setTitle(file.name.replace(/\.[^.]+$/, "").slice(0, 80))
      setPin(null)
      setPlaying(false)
    } catch {
      URL.revokeObjectURL(url)
      setError("This image could not be opened.")
    } finally {
      setBusy(false)
    }
  }

  const amount = eth(price)
  // Surface V2 FixedPriceSale credits a fixed 500 bps for an eligible
  // referrer and rounds down in wei. These are scenarios, never settings.
  const validPrice = amount && amount.wei <= maxUint256 / 500n
  const share = amount && referral ? amount.wei * 500n / 10000n : 0n
  const credit = formatEther((amount?.wei ?? 0n) - share)
  const fee = formatEther(share)
  const issue = !title.trim() ? "Enter the collection title."
    : !validPrice ? "Enter a valid ETH price with up to 18 decimal places."
    : !/^[1-9]\d*$/.test(cap) || !Number.isSafeInteger(Number(cap)) ? "Enter a positive whole supply cap."
    : ""

  async function download() {
    if (issue || !amount) return
    if (payout.trim() && !publicAddress(payout.trim())) {
      setError("Enter a valid public payout address or leave it blank.")
      return
    }
    setBusy(true)
    setError("")
    try {
      const plan = {
        status: "Local draft. No collection created.",
        title: title.trim(), supplyCap: cap, priceETH: amount.canonical, proposedPayout: payout.trim() || null,
        example: {
          model: "Surface V2 fixed-price sale, one mint, excluding gas and royalties. Credits require withdrawal.",
          referrer: referral ? "eligible" : "explicit zero address", payoutETH: credit, referralETH: fee,
        },
        art: image ? { original: image.file.name } : {
          study: "Chromatic Fold", sample, foldWidth: width / 100,
          pinned: pin && { sample: pin.sample, foldWidth: pin.width / 100 },
        },
      }
      const files = [new File([JSON.stringify(plan, null, 2)], "release.json")]
      if (image) files.push(image.file)
      else {
        files.push(new File([fragment], "study.frag"), new File([player(sample, width)], "play.html"))
        if (pin) files.push(new File([await (await fetch(pin.url)).blob()], "comparison.png"))
      }
      const playbackNotes = image ? "Open your original image in files/." :
        "Open the play.html file in files/ with WebGL enabled. Click or press Space to play and pause. Sample numbers are local. The renderer needs its own support for token seeds."
      const archive = await backupZip(await addOriginals([], files), {
        title: title.trim(), artist: "", playbackNotes,
      })
      downloadBlob(archive, "collection-draft.zip")
      setReview(null)
    } catch {
      setError("Could not create the draft. Check your file and browser download settings.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="plan">
      <div className="plan-art plan-study">
        <div className="plan-frame">
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img alt="Selected local artwork" src={image.url} />
          ) : (
            <canvas ref={canvas} hidden={unsupported} aria-label="Chromatic Fold, a generative color study" />
          )}
          {!image && unsupported && <p>WebGL unavailable. Use your own image or download the sample to play on another device.</p>}
          {pin && <figure>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pin.url} alt="Pinned sample" />
            <figcaption>{pin.sample} · {pin.width}%</figcaption>
          </figure>}
        </div>
        <div className="plan-tools">
          {image ? (
            <button onClick={() => {setImage(null); setTitle("Chromatic Fold"); setError("")}}>Use WebGL study</button>
          ) : (
            <>
              <button aria-label="Previous sample" onClick={() => setSample(sample === 1 ? 1000 : sample - 1)}><Icon name="arrow" angle={180} /></button>
              <span aria-live="polite">Sample {String(sample).padStart(3, "0")}</span>
              <button aria-label="Next sample" onClick={() => setSample(sample % 1000 + 1)}><Icon name="arrow" /></button>
              <button disabled={unsupported} aria-pressed={!!pin} onClick={() =>
                setPin(pin ? null : { url: canvas.current!.toDataURL(), sample, width })
              }>{pin ? "Unpin sample" : "Pin sample"} <Icon name={pin ? "close" : "plus"} /></button>
              <button disabled={unsupported} aria-label={playing ? "Pause study" : "Play study"} onClick={() => setPlaying(!playing)}>
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden>
                  <path d={playing ? "M7 3v14M13 3v14" : "M6 3l11 7-11 7Z"} />
                </svg>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="plan-form">
        <h1>Plan a <em>collection</em></h1>
        <p className="plan-hint">{image ? "Still image preview." : "WebGL study · Sample outputs."} Surface V2 needs a deployed renderer and a separate sale contract.</p>
        <div className="plan-title">
          <label>Title<input value={title} maxLength={80} onChange={e => setTitle(e.target.value)} /></label>
          <button disabled={busy} onClick={() => fileInput.current?.click()}>Use my image <Icon name="plus" /></button>
          <input ref={fileInput} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={e => {
            const file = e.target.files?.[0]
            if (file) void importImage(file)
            e.target.value = ""
          }} />
        </div>
        {!image && <label className="plan-slider">Fold width
          <input type="range" min={1} max={100} value={width} onChange={e => setWidth(Number(e.target.value))} />
        </label>}
        <div className="plan-pair">
          <label>Price · ETH<input name="price" inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} /></label>
          <label>Supply cap<input name="cap" inputMode="numeric" value={cap} onChange={e => setCap(e.target.value)} /></label>
        </div>
        <div className="plan-referral">
          <Link href="/docs/surface/guides/surface-v2">Referral preview · Surface V2 <Icon name="open" /></Link>
          <button role="switch" aria-label="Preview an eligible referrer" aria-checked={referral} onClick={() => setReferral(!referral)}>
            {referral ? "5%" : "None"} <span />
          </button>
        </div>
        <div aria-live="polite">
          {issue ? <div role="alert">{issue}</div> : (
            <div className="plan-pair plan-quote">
              <div><small>Payout per mint</small>{credit} ETH</div>
              <div><small>Referrer</small>{fee} ETH</div>
            </div>
          )}
        </div>
        {error && review === null && <div role="alert">{error}</div>}
        <button className="plan-primary" disabled={busy || !!issue} onClick={() => {
          setError("")
          setPlaying(false)
          setReview(image?.url ?? (unsupported ? "" : canvas.current!.toDataURL()))
        }}>Review draft <Icon name="arrow" /></button>
        <small>Local draft · No collection created</small>
      </div>

      {review !== null && <Panel title={title} close={() => {if (!busy) setReview(null)}}>
        <div className="plan-review">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {review && <img src={review} alt="Collection draft" />}
          <p>{cap} works · {amount?.canonical} ETH each</p>
          <p>One mint credits {credit} ETH to payout and {fee} ETH to the referrer. Credits require withdrawal. Gas and royalties are separate.</p>
          <p>{referral ? "This example uses an eligible referrer." : "This example uses the zero address. A default mint can use a saved referrer."}</p>
          <label>Proposed payout wallet (optional)<input placeholder="Public 0x address" value={payout} onChange={e => {setPayout(e.target.value); setError("")}} /></label>
          <p>Includes your plan and {image ? "original image." : "the WebGL player and shader. Sample numbers are local."}</p>
          {error && <div role="alert">{error}</div>}
          <button className="prime" disabled={busy} onClick={download}>Download collection draft <Icon name="download" /></button>
          <Link className="row" href={address ? studioToolHref(address, "create") : "/studio"}>
            {address ? "Open collection setup" : "Connect in Studio to create a collection"} <Icon name="open" />
          </Link>
          <Link className="row" href="/docs/surface/guides/surface-v2">Surface V2 setup guide <Icon name="open" /></Link>
        </div>
      </Panel>}
    </section>
  )
}
