"use client"

import { useEffect, useRef, useState } from "react"
import s from "./AuctionDiagram.module.css"

// PND's poster for L’Orage Arrive. The auction and amounts are illustrative.
const poster = "https://pnd.fyi/cdn/media-cache/v1/6c/6c86627107d47a12a1d8b43e763c9984c3c191a5406c0a1af016ae0f212eda94.webp"

const bids = ["—", "0.1 ETH", "0.2 ETH"]
const frames = [
  { at: 0,    sites: 0, contract: 0, sending: 0 },
  { at: 400,  sites: 0, contract: 0, sending: 1 },
  { at: 1300, sites: 0, contract: 1, sending: 0 },
  { at: 1800, sites: 1, contract: 1, sending: 0 },
  { at: 2600, sites: 1, contract: 1, sending: 2 },
  { at: 3500, sites: 1, contract: 2, sending: 0 },
  { at: 4000, sites: 2, contract: 2, sending: 0 },
]
const settled = frames[frames.length - 1]

export function AuctionDiagram() {
  const diagram = useRef<HTMLElement>(null)
  const [frame, setFrame] = useState(settled)

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    if (motion.matches || !diagram.current || !("IntersectionObserver" in window)) return

    // Keep the completed illustration for short viewports and non-scripted visits.
    const threshold = 0.8
    if (diagram.current.clientHeight * threshold > window.innerHeight) return
    setFrame(frames[0])
    const timers: number[] = []
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio < threshold) return
      observer.disconnect()
      for (const step of frames.slice(1)) {
        timers.push(window.setTimeout(() => setFrame(step), step.at))
      }
    }, { threshold })
    observer.observe(diagram.current)
    function stop() {
      observer.disconnect()
      timers.forEach(id => window.clearTimeout(id))
    }
    function finish() {
      stop()
      setFrame(settled)
    }
    motion.addEventListener("change", finish)
    return () => {
      stop()
      motion.removeEventListener("change", finish)
    }
  }, [])

  return (
    <figure ref={diagram} className={s.diagram} aria-label="Two sites share one auction">
      <svg viewBox="0 0 840 610" role="img"
        aria-label="A 0.1 ETH bid on PND is outbid by 0.2 ETH on your site. Your contract on Ethereum records both bids. Both sites show 0.2 ETH.">
        <defs>
          <pattern id="auction-hatch" width="5" height="5" patternUnits="userSpaceOnUse">
            <path d="M0 5L5 0" stroke="currentColor" />
          </pattern>
        </defs>
        {["PND", "Your site"].map((site, i) => (
          <g key={site} transform={`translate(${8 + i * 430} 6)`}>
            <g className={s.edges}>
              <path fill="#fffefa" d="M0 252L84 0H394L310 252Z" />
              <path fill="#e5e5de" d="M0 252v13h310v-13Z" />
              <path fill="url(#auction-hatch)" d="M310 252L394 0v13L310 265Z" />
            </g>
            <image href={poster} x="12" y="12" width="286" height="190.55"
              transform="matrix(1 0 -.293 .88 84 0)" />
            <text x="26" y="232" className={s.title}>{site}</text>
            <text x="298" y="232" textAnchor="end" className={s.amount}>{bids[frame.sites]}</text>
            <g transform="translate(166 284)" className={i ? s.right : s.left}>
              <path className={s.arrow} transform={i ? "scale(-1 1)" : undefined}
                d="M0 0L134 122m-18-1 18 1-2-18" />
              {frame.sending === i + 1 && (
                <text className={s.offer} textAnchor="middle" y="8">{bids[frame.sending]}</text>
              )}
              {frame.contract !== frame.sites && <circle className={s.returning} r="6" />}
            </g>
          </g>
        ))}
        <g className={s.edges}>
          <path fill="#222320" d="M136 574L184 430H684L636 574Z" />
          <path fill="#484943" d="M136 574v23H636V574Z" />
          <path fill="#75766e" d="M636 574L684 430v23L636 597Z" />
        </g>
        <g fill="var(--paper)" textAnchor="middle">
          <text x="418" y="488" className={s.title}>Your auction contract</text>
          <text x="402" y="544" className={s.amount}>Highest bid　{bids[frame.contract]}</text>
        </g>
      </svg>
      <figcaption>Example · <i>L’Orage Arrive</i> by 4448digitalart.eth</figcaption>
    </figure>
  )
}
