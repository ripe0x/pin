"use client"

import { useEffect, useSyncExternalStore } from "react"
import { OptimizedImage } from "@/components/OptimizedImage"
import { OnchainArt } from "@/components/mint/OnchainArt"
import { Art } from "@/components/artist-page/Art"
import type { PageWork } from "@/lib/artist-page"
import s from "./pages.module.css"

// One piece page at a time, so one shared flag links the button to the art.
let playing = false
const listeners = new Set<() => void>()
const setPlaying = (value: boolean) => {
  playing = value
  listeners.forEach((notify) => notify())
}
const usePlaying = () =>
  useSyncExternalStore(
    (notify) => {
      listeners.add(notify)
      return () => listeners.delete(notify)
    },
    () => playing,
    () => false,
  )

/** Shows the still. The program runs only after the visitor asks for it. */
export function PieceArt({ image, program, title }: { image: string; program: string | null; title: string }) {
  const on = usePlaying()
  useEffect(() => () => setPlaying(false), [])
  return (
    <div className={s.piece}>
      {(on && program) || !image ? (
        <OnchainArt imageUrl={image} animationUrl={program} title={title} />
      ) : (
        <OptimizedImage src={image} alt={title} width={1600} loading="eager" />
      )}
    </div>
  )
}

/** A work's onchain program, fetched only once the visitor presses Play. */
export function WorkArt({ work }: { work: PageWork }) {
  const on = usePlaying()
  useEffect(() => () => setPlaying(false), [])
  return (
    <div className={s.piece}>
      <Art work={work} play={on} />
    </div>
  )
}

export function PlayButton() {
  const on = usePlaying()
  return (
    <button type="button" aria-pressed={on} onClick={() => setPlaying(!on)}>
      {on ? "Show still" : "Play work"}
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
        {on ? <path d="M6 5h4v14H6zM14 5h4v14h-4z" /> : <path d="M7 4v16l13-8z" />}
      </svg>
    </button>
  )
}
