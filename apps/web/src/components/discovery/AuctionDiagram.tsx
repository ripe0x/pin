"use client"

import { useEffect, useRef, useState } from "react"
import { AuctionWireframe, ink, labels, sites } from "./AuctionWireframe"
import s from "./AuctionDiagram.module.css"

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
      <AuctionWireframe>
        <g textAnchor="middle" fill={ink} stroke="none">
          {labels.map(({ title, x, y }) => (
            <text key={title} x={x} y={y}>{title}</text>
          ))}
        </g>
        {sites.map(({ route }, i) => (
          <path key={route} d={route} pathLength="100" className={s.motion} style={{ animationDelay: `${i ? 2600 : 400}ms, 1300ms, 3500ms` }} />
        ))}
      </AuctionWireframe>
    </figure>
  )
}
