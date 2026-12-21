"use client"

import { useEffect, useRef, useState } from "react"
import s from "./AuctionDiagram.module.css"

const bids = ["—", "0.1 ETH", "0.2 ETH"]
const frames = [
  { at: 0,    sites: 0, contract: 0, offer: 0 },
  { at: 400,  sites: 0, contract: 0, offer: 1 },
  { at: 1300, sites: 0, contract: 1, offer: 1 },
  { at: 1800, sites: 1, contract: 1, offer: 0 },
  { at: 2600, sites: 1, contract: 1, offer: 2 },
  { at: 3500, sites: 1, contract: 2, offer: 2 },
  { at: 4000, sites: 2, contract: 2, offer: 0 },
]
const settled = frames[frames.length - 1]

// Both paths run from a site's bid mark to the same cell in the contract.
const sites = [
  { title: "PND", origin: "8 122", label: "56 49", route: "M187 130V187L253 166V240" },
  { title: "Your site", origin: "227 53", label: "423 125", route: "M327 86V143L253 166V240" },
]

function Website({ origin, mirrored }: { origin: string; mirrored: boolean }) {
  return (
    <g transform={`matrix(.76 -.24 .56 .43 ${origin})`}>
      <rect width="213" height="135" fill="var(--wash)" />
      <path d="M0 16H213M8 8h4m5 0h4m5 0h4M40 8H201" strokeWidth="1" />
      <path transform={`translate(${mirrored ? 113 : 17} 34)`} fill="currentColor" stroke="none"
        d="M0 0h20v20L10 10H0zM21 0h20L21 20zM42 0h20v10H52v10H42zM63 0h20v20H73V10H63z
           M0 21h10v10H0zM21 21h10v10H21zM31 31h10v10H31zM42 21h20L42 41zM63 21h20L73 31l10 10H63z
           M0 42h10v10h10v10H0zM21 42h20v20zM42 42h10v10h10v10H42zM73 42h10v10H73z
           M0 63h20L0 83zM21 63h20L31 73l10 10H21zM52 63h10v10H52zM63 63h20v20z" />
      <g transform={`translate(${mirrored ? 15 : 120} 31)`}>
        <path d="M0 0h76M0 10h64M0 28h76M0 38h72M0 48h50" strokeWidth="1.3" />
        <rect y="65" width="76" height="21" className={s.bid} />
      </g>
    </g>
  )
}

function Contract() {
  return (
    <g transform="matrix(.76 -.24 .56 .43 85 253)">
      <rect width="314" height="111" />
      <g transform="translate(9 11)" strokeWidth="1">
        {Array.from({ length: 40 }, (_, i) => (
          <rect key={i} x={(i % 10) * 30} y={Math.floor(i / 10) * 23} width="26" height="19"
            fill={[2, 17, 23, 38].includes(i) ? "currentColor" : "none"}
            className={i === 25 ? s.bid : undefined} />
        ))}
      </g>
    </g>
  )
}

function Label({ at, title, amount }: { at: string; title: string; amount: string }) {
  return (
    <g transform={`translate(${at})`} stroke="none">
      <text fill="currentColor">{title}</text>
      <text className={s.amount} y="1.47em">{amount}</text>
    </g>
  )
}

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

  const returning = frame.contract !== frame.sites
  return (
    <figure ref={diagram} className={s.diagram} aria-label="Two sites share one auction">
      <svg viewBox="-8 -26 498 359" textAnchor="middle" role="img"
        aria-label="Example auction. A 0.1 ETH bid on PND is outbid by 0.2 ETH on your site. Your contract on Ethereum records both bids. Both sites show 0.2 ETH.">
        <Contract />
        <path className={s.guides} d="M41 133v65l234-74V62M135 113V282M355 74V207" />
        <path className={s.route} d="M187 130V187L253 166 327 143V86M253 166V240" />
        <path className={s.leaders} d="M56 107V86M423 73V100M375 229V266" />
        {sites.map(({ title, origin, label, route }, i) => {
          const bidder = frame.offer === i + 1
          return (
            <g key={title}>
              <Website origin={origin} mirrored={i === 1} />
              <Label at={label} title={title} amount={bidder ? `${bids[frame.offer]} bid` : bids[frame.sites]} />
              {(bidder || returning) && (
                <path key={returning ? "back" : "out"} d={route} pathLength="100"
                  className={returning ? s.returning : s.sending} />
              )}
            </g>
          )
        })}
        <Label at="375 290" title="Your auction contract" amount={bids[frame.contract]} />
      </svg>
    </figure>
  )
}
