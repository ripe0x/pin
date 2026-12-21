"use client"

import { useEffect, useRef, useState } from "react"
import s from "./AuctionDiagram.module.css"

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

function Plate({ width, title, amount }: { width: number; title: string; amount: string }) {
  // Every plate has the same projection and thickness. Its origin is the top center.
  const left = -width / 2 - 44
  return (
    <g>
      <g className={s.edges}>
        <path d={`M${left} 176l88 -176h${width}l-88 176Z v16h${width}`} />
        <path fill="url(#auction-hatch)" d={`M${left + width} 176v16l88 -176V0`} />
      </g>
      <text y="76" className={s.title}>{title}</text>
      <text y="128" className={s.amount}>{amount}</text>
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

  return (
    <figure ref={diagram} className={s.diagram} aria-label="Two sites share one auction">
      <svg viewBox="0 0 840 560" textAnchor="middle" role="img"
        aria-label="Example auction. A 0.1 ETH bid on PND is outbid by 0.2 ETH on your site. Your contract on Ethereum records both bids. Both sites show 0.2 ETH.">
        <defs>
          <pattern id="auction-hatch" width="8" height="8" patternUnits="userSpaceOnUse">
            <path d="M0 8L8 0" stroke="currentColor" />
          </pattern>
        </defs>
        {["PND", "Your site"].map((site, i) => (
          <g key={site} transform={`translate(${202 + i * 436} 8)`}>
            <Plate width={300} title={site} amount={bids[frame.sites]} />
            <g transform="translate(0 216)" className={i ? s.right : s.left}>
              <path className={s.arrow} transform={i ? "scale(-1 1)" : undefined}
                d="M0 0L134 112m-18-1 18 1-4-18" />
              {frame.sending === i + 1 && (
                <g className={s.offer}>
                  <rect x="-2.2em" y="-.6em" width="4.4em" height="1.2em" fill="var(--wash)" />
                  <text y=".35em">{bids[frame.sending]}</text>
                </g>
              )}
              {frame.contract !== frame.sites && <circle className={s.returning} r="6" />}
            </g>
          </g>
        ))}
        <g transform="translate(420 360)">
          <Plate width={492} title="Your auction contract" amount={`Highest bid　${bids[frame.contract]}`} />
        </g>
      </svg>
    </figure>
  )
}
