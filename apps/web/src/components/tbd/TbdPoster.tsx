"use client"

import Link from "next/link"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { beatMs, compactWidth, score, turn, turnMs, wideWidth, type Pose } from "./poster"
import styles from "./tbd.module.css"

const compact = score(false)
const wide = score(true)

function Print({ pose, landscape }: { pose: Pose; landscape: boolean }) {
  const { letters, mount: { x, y, w, h, size: s } } = pose
  return <svg className={landscape ? styles.landscape : styles.square}
    viewBox={`0 0 ${landscape ? wideWidth : compactWidth} 1000`} preserveAspectRatio="none">
    {letters.map(({ face, x, y, w, h, angle, slide = 0 }, i) => Math.abs(slide) < 1 &&
      <svg x={x} y={y} width={w} height={h} key={i} overflow="hidden" viewBox="0 0 1 1"
        preserveAspectRatio="none" transform={angle ? `rotate(${angle} ${x + w / 2} ${y + h / 2})` : undefined}>
        <use href={`#tbd-${face}`} y={slide} />
      </svg>)}
    <g transform={`translate(${x} ${y})`}>
      <rect width={w} height={h} fill="var(--stock)" />
      <path d={`M0 0h${s}L0 ${s}Z M${w} 0h-${s}l${s} ${s}Z M${w} ${h}h-${s}l${s} -${s}Z M0 ${h}h${s}L0 ${h - s}Z`} />
    </g>
  </svg>
}

// Use elapsed visible time. The page sleeps between turns and preserves the
// current composition while the artist is working further down the page.
function Film({ children, playing }: { children: ReactNode; playing: boolean }) {
  const elapsed = useRef(0)
  const [clock, setClock] = useState(0)
  const [landscape, setLandscape] = useState<boolean | null>(null)

  useEffect(() => {
    const media = window.matchMedia("(min-aspect-ratio: 1/1)")
    const resize = () => setLandscape(media.matches)
    resize()
    media.addEventListener("change", resize)
    return () => media.removeEventListener("change", resize)
  }, [])

  useEffect(() => {
    if (!playing) return
    let started: number | null = null
    let timer = 0, frame = 0
    function stop() {
      if (started !== null) elapsed.current = performance.now() - started
      started = null
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
    function draw() {
      if (started === null) return
      const now = performance.now() - started
      const rest = beatMs - turnMs - (now % beatMs)
      if (rest > 0) {
        setClock(now - now % beatMs)
        timer = window.setTimeout(() => { frame = requestAnimationFrame(draw) }, rest)
      } else {
        setClock(now)
        frame = requestAnimationFrame(draw)
      }
    }
    function sync() {
      if (document.hidden) return stop()
      if (started !== null) return
      started = performance.now() - elapsed.current
      draw()
    }
    sync()
    document.addEventListener("visibilitychange", sync)
    return () => {
      document.removeEventListener("visibilitychange", sync)
      stop()
    }
  }, [playing])

  const index = Math.floor(clock / beatMs) % wide.length
  const progress = (clock % beatMs - beatMs + turnMs) / turnMs
  return <svg className={styles.plate} focusable="false" fill="currentColor">
    {children}
    {landscape !== true && <Print pose={turn(compact, index, progress)} landscape={false} />}
    {landscape !== false && <Print pose={turn(wide, index, progress)} landscape />}
  </svg>
}

export function TbdPoster({ children }: { children: ReactNode }) {
  const [playing, setPlaying] = useState(false)
  const [onCover, setOnCover] = useState(true)
  const stage = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const sync = () => setOnCover(el.getBoundingClientRect().bottom > 0)
    sync()
    window.addEventListener("scroll", sync, { passive: true })
    window.addEventListener("resize", sync)
    return () => {
      window.removeEventListener("scroll", sync)
      window.removeEventListener("resize", sync)
    }
  }, [])
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)")
    const sync = () => setPlaying(!preference.matches)
    sync()
    preference.addEventListener("change", sync)
    return () => preference.removeEventListener("change", sync)
  }, [])

  return <section className={styles.cover}>
    <div className={styles.stage} ref={stage} aria-hidden="true">
      <Film playing={playing && onCover}>{children}</Film>
    </div>
    <div className={styles.caption}>
      <h1><span>TBD. </span>What would you make<br /><em>if it was already collected?</em></h1>
      <Link className={styles.begin} href="/tbd/create">
        Start a project
        <svg viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true">
          <path d="M2 11h18M12 3l8 8-8 8" />
        </svg>
      </Link>
    </div>
  </section>
}
