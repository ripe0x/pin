"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { arrangeGallery, type GalleryWork } from "@/lib/discovery"
import { Arrow, Artwork, Credit, Stepper } from "./Artwork"
import s from "./discovery.module.css"

export function Gallery({ works }: { works: GalleryWork[] }) {
  const wall = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const [bounds, setBounds] = useState({ width: 0, height: 0, inset: 0 })
  const [ratios, setRatios] = useState<Record<string, number>>({})
  const [selected, select] = useState(works[0]?.href)
  const [expanded, setExpanded] = useState(false)

  const usable = works.filter(work => ratios[work.href] !== 0)
  const index = Math.max(0, usable.findIndex(work => work.href === selected))
  const active = usable[index]
  const at = (offset: number) => usable[(index + offset + usable.length) % usable.length]
  const move = (offset: number) => select(at(offset)?.href)

  useEffect(() => {
    const el = wall.current
    if (!el) return
    const observer = new ResizeObserver(() => setBounds({
      width: el.clientWidth, height: el.clientHeight, inset: parseFloat(getComputedStyle(el).paddingLeft),
    }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return
      if (!expanded && (document.querySelector("dialog[open]") ||
          (wall.current?.getBoundingClientRect().bottom ?? 0) <= 0)) return
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable=true]")) return
      if (e.key === "ArrowLeft") move(-1)
      if (e.key === "ArrowRight") move(1)
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  })

  if (!active) return null
  const neighbors = usable.length > 2
  const ratio = (work: GalleryWork) => ratios[work.href] || work.ratio || 1
  const frames = bounds.width && bounds.height
    ? arrangeGallery(bounds.width, bounds.height, bounds.inset, ratio(active),
        neighbors ? ratio(at(-1)) : undefined, neighbors ? ratio(at(1)) : undefined)
    : [null, undefined, null]
  const remember = (work: GalleryWork, value: number) =>
    setRatios(old => old[work.href] === value ? old : { ...old, [work.href]: value })

  return (
    <section aria-label="Featured artwork" aria-roledescription="carousel" className={s.gallery}>
      <div
        ref={wall}
        className={s.stage}
        data-solo={!frames[0]}
        onTouchStart={({ touches }) => {
          touch.current = touches.length === 1 ? { x: touches[0].clientX, y: touches[0].clientY } : null
        }}
        onTouchEnd={({ changedTouches }) => {
          const end = changedTouches.item(0)
          if (!touch.current || !end) return
          const dx = end.clientX - touch.current.x
          if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(end.clientY - touch.current.y)) move(dx > 0 ? -1 : 1)
          touch.current = null
        }}
      >
        {frames.map((frame, i) => {
          // Narrow screens show one work. Load the next and previous ones out
          // of sight once it is in, so stepping does not wait on the network.
          if (frame === null && !(neighbors && ratios[active.href])) return null
          const item = at(i - 1)
          const style = frame ? {
            width: frame.width, height: frame.height, transform: `translate(-50%, -50%) translateX(${frame.x}px)`,
          } : frame === null ? { display: "none" } : undefined
          const image = <Artwork work={item} priority onRatio={v => remember(item, v)}
            onUnavailable={() => remember(item, 0)} />
          return (
            <Link key={item.href} className={s.frame} style={style} href={item.href} prefetch={false}
              aria-label={`${i === 1 ? "Open" : "Show"} ${item.title}`}
              onClick={i === 1 ? undefined : e => {
                if (!e.metaKey && !e.shiftKey && !e.ctrlKey) {
                  e.preventDefault()
                  move(i - 1)
                }
              }}>
              {image}
            </Link>
          )
        })}
      </div>
      <div className={s.bar}>
        <div className={s.views}>
          <Link prefetch={false} href="/works">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor">
              <path d="M1 1h5.5v5.5H1zM9.5 1H15v5.5H9.5zM1 9.5h5.5V15H1zM9.5 9.5H15V15H9.5z" />
            </svg>
            Browse works
          </Link>
          <button type="button" aria-label="View art only" onClick={() => {
            setExpanded(true)
            dialog.current?.showModal()
          }}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3">
              <path d="M1 7V1h6m4 0h6v6m0 4v6h-6m-4 0H1v-6" />
            </svg>
          </button>
        </div>
        <div aria-live="polite" aria-atomic="true" className={s.caption}>
          <Link prefetch={false} href={active.href} title={active.title}>{active.title}</Link>
          {active.artist ? <Credit artist={active.artist} /> : <Link prefetch={false} href={active.href}>View auction <Arrow /></Link>}
        </div>
        <Stepper index={index} count={usable.length} onMove={move} label="artwork" />
      </div>
      <div className={s.promise}>
        <p>Run auctions and release generative art with your own contracts.</p>
        <Link href="/studio">Open Studio <Arrow /></Link>
      </div>
      <dialog ref={dialog} aria-label={active.title} className={s.expanded}
        onClose={() => setExpanded(false)} onClick={() => dialog.current?.close()}>
        {expanded && <Artwork work={active} priority />}
        <button type="button" aria-label="Close artwork">×</button>
      </dialog>
    </section>
  )
}
