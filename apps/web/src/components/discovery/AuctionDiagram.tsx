"use client"

import { useEffect, useRef, useState } from "react"
import s from "./AuctionDiagram.module.css"

// Both paths run from a site's bid mark to the same cell in the contract.
const sites = [
  { title: "PND", origin: "8 122", label: "56 66", route: "M187 130V187L253 166V240" },
  { title: "Your site", origin: "227 53", label: "423 119", route: "M327 86V143L253 166V240" },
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

export function AuctionDiagram() {
  const diagram = useRef<HTMLElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!diagram.current || !("IntersectionObserver" in window)) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio < 0.8) return
      observer.disconnect()
      setVisible(true)
    }, { threshold: 0.8 })
    observer.observe(diagram.current)
    return () => observer.disconnect()
  }, [])

  return (
    <figure ref={diagram} className={s.diagram} data-visible={visible || undefined}>
      <svg viewBox="-8 -18 498 338" textAnchor="middle" role="img"
        aria-label="PND and your site both accept bids on the same auction through a contract you own on Ethereum.">
        <Contract />
        <path className={s.guides} d="M41 133v65l234-74V62M135 113V282M355 74V207" />
        <path className={s.route} d="M187 130V187L253 166 327 143V86M253 166V240" />
        <path className={s.leaders} d="M56 107V76M423 73V96M375 229V260" />
        {sites.map(({ title, origin, label, route }, i) => (
          <g key={title}>
            <Website origin={origin} mirrored={i === 1} />
            <text transform={`translate(${label})`}>{title}</text>
            <path d={route} pathLength="100" className={s.motion} style={{ animationDelay: `${i ? 2600 : 400}ms, 1300ms, 3500ms` }} />
          </g>
        ))}
        <text x="375" y="284">Your auction contract</text>
      </svg>
    </figure>
  )
}
