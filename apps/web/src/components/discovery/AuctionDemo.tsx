"use client"

import Link from "next/link"
import { useEffect, useRef, useState, type CSSProperties } from "react"
import { Logo } from "@/components/Logo"
import { Artwork } from "./Artwork"
import s from "./AuctionDemo.module.css"

// The poster used on PND’s auction shelf. The original work is a video.
const work = {
  title: "L’Orage Arrive",
  href: "/0xb491b139b51b2fe0701e425f6337f6d41c1ca1f5/4",
  image: "https://pnd.fyi/cdn/media-cache/v1/6c/6c86627107d47a12a1d8b43e763c9984c3c191a5406c0a1af016ae0f212eda94.webp",
}

const sites = { pnd: "PND", artist: "your site" }
type Site = keyof typeof sites
type Bid = { amount: number; from: Site; phase: "sending" | "returning" | "idle" }

const start: Bid = { amount: 0, from: "pnd", phase: "idle" }
const send = 880
const sync = 500
const timing = { "--send": `${send}ms`, "--sync": `${sync}ms` } as CSSProperties

// Amounts are tenths of an ETH. Keep raises at or above the house’s 5% minimum.
function raise(amount: number) {
  return amount + Math.max(1, Math.ceil(amount / 20))
}

function price(amount: number) {
  return `${amount / 10} ETH`
}

export function AuctionDemo() {
  const diagram = useRef<HTMLElement>(null)
  const [bid, setBid] = useState(start)
  const [offline, setOffline] = useState(false)
  const [playback, setPlayback] = useState<"waiting" | "playing" | "manual">("waiting")
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    function preference() {
      setReduced(motion.matches)
      if (motion.matches) setPlayback("manual")
    }
    preference()
    motion.addEventListener("change", preference)
    return () => motion.removeEventListener("change", preference)
  }, [])

  useEffect(() => {
    if (playback !== "waiting" || !diagram.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio >= .9) setPlayback(mode => mode === "waiting" ? "playing" : mode)
    }, { threshold: .9 })
    observer.observe(diagram.current)
    return () => observer.disconnect()
  }, [playback])

  const pending = bid.phase !== "idle"
  const next = raise(bid.amount)
  const recorded = bid.phase === "returning" ? next : bid.amount
  const intro = playback === "playing" && !pending && bid.amount < 2

  useEffect(() => {
    if (bid.phase === "sending" && !reduced) {
      const timer = setTimeout(() => setBid({ ...bid, phase: "returning" }), send)
      return () => clearTimeout(timer)
    }
    if (pending) {
      const timer = setTimeout(() => setBid({ ...bid, amount: next, phase: "idle" }), reduced ? 0 : sync)
      return () => clearTimeout(timer)
    }
    // A single introduction. Any manual bid or outage takes over the auction.
    if (!intro) return
    const timer = setTimeout(() => {
      setBid({ ...bid, from: bid.amount ? "artist" : "pnd", phase: "sending" })
    }, bid.amount ? 1100 : 650)
    return () => clearTimeout(timer)
  }, [bid, intro, next, pending, reduced])

  function site(key: Site) {
    const pnd = key === "pnd"
    const sending = bid.from === key && bid.phase === "sending"
    return (
      <div className={pnd ? s.pnd : s.artist} role="group" aria-label={sites[key]}>
        <div className={s.address} aria-hidden="true">{pnd ? "pnd.fyi" : "yourname.art"}</div>
        {pnd && offline ? (
          <div className={s.offline}>
            <strong>PND is offline</strong>
            Your site still takes bids.
          </div>
        ) : (
          <>
            <div className={s.masthead} aria-hidden="true">
              {pnd ? <><Logo /><span>All works　 Artists　 Auctions</span></>
                : <><b>4448</b><span>Index　 About</span></>}
            </div>
            {pnd ? (
              <Link className={s.art} href={work.href} prefetch={false}
                aria-label={`View ${work.title} by 4448digitalart.eth`}>
                <Artwork work={work} />
              </Link>
            ) : (
              <div className={s.art}><Artwork work={work} /></div>
            )}
            <div className={s.sale}>
              {pnd && <div className={s.credit}><i>{work.title}</i>4448digitalart.eth</div>}
              <div className={s.price}>
                Highest bid
                <strong key={bid.amount} className={bid.amount ? s.updated : undefined}>{bid.amount ? price(bid.amount) : "—"}</strong>
              </div>
              <button type="button" aria-disabled={pending} data-sending={sending}
                aria-label={`Bid ${price(next)} on ${sites[key]} (simulation)`}
                onClick={() => {
                  if (pending) return
                  setPlayback("manual")
                  setBid({ ...bid, from: key, phase: "sending" })
                }}>
                Bid {price(next)}
              </button>
            </div>
          </>
        )}
      </div>
    )
  }

  return (
    <figure ref={diagram} className={s.demo} style={timing} aria-label="Simulated auction">
      <figcaption className={s.controls}>
        <span>Simulated bids<small>No wallet needed</small></span>
        <button type="button" onClick={() => {
          setPlayback("manual")
          setOffline(!offline)
        }}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M10 1v9M5.7 4a7.5 7.5 0 1 0 8.6 0" />
          </svg>
          {offline ? "Restore PND" : "Take PND offline"}
        </button>
        <button type="button" aria-label="Replay simulation" onClick={() => {
          setOffline(false)
          setBid(start)
          setPlayback("playing")
        }}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M3 2v6h6M3 8a7.3 7.3 0 1 1 1 6" />
          </svg>
          Replay
        </button>
      </figcaption>
      <div className={s.sites}>
        {site("pnd")}
        {site("artist")}
      </div>
      <div className={s.paths} aria-hidden="true">
        {(["pnd", "artist"] as const).map(key => (
          <div key={key} className={s.path} hidden={key === "pnd" && offline}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none">
              <path d="M0 0C0 70 100 30 100 100" fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" />
            </svg>
            {bid.phase === "sending" && bid.from === key && <span className={s.offer}>{price(next)}</span>}
            {bid.phase === "returning" && <span className={s.receipt} />}
          </div>
        ))}
      </div>
      <div className={s.contract}>
        <strong key={recorded} className={recorded ? s.updated : undefined}>{recorded ? price(recorded) : "No bids yet"}</strong>
        Your auction contract on Ethereum
      </div>
      <p className="sr-only" role="status">
        {offline ? "PND is offline. You can still bid on your site." : "Both sites are online."}
        {" "}{pending ? `Bidding ${price(next)} on ${sites[bid.from]}.`
          : bid.amount ? `Highest bid ${price(bid.amount)} via ${sites[bid.from]}.` : "No bids yet."}
      </p>
    </figure>
  )
}
