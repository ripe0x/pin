"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import type { GalleryWork } from "@/lib/discovery"
import { galleryDocument } from "@/lib/gallery-export-program"
import { images } from "@/lib/solitude-gallery"
import { Arrow, Artwork, Credit, Stepper } from "./Artwork"
import s from "./discovery.module.css"

const pairs = [[2, 3], [1, 5], [4, 6]]

export function Solitude({ work }: { work: GalleryWork }) {
  const [index, setIndex] = useState(0)
  const [playing, play] = useState(false)
  const [html, setHtml] = useState<string[]>([])
  const [error, setError] = useState(false)
  const ids = pairs[index]

  useEffect(() => {
    if (!playing) return
    const controller = new AbortController()
    Promise.all(ids.map(async id => {
      const result = await fetch(`/works/form-of-solitude/${id}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(25_000)]) })
      if (!result.ok) throw Error()
      const document = galleryDocument(await result.text())
      if (!document) throw Error()
      return document
    })).then(docs => {
      if (!controller.signal.aborted) setHtml(docs)
    }).catch(() => {
      if (controller.signal.aborted) return
      setError(true)
      play(false)
    })
    return () => controller.abort()
  }, [playing, ids])

  return (
    <section className={s.series}>
      <div className={s.head}>
        <div>
          <p>Generative art</p>
          <h2>{work.title}</h2>
          {work.artist && <Credit artist={work.artist} />}
        </div>
        <Link href={work.href} prefetch={false}>View collection <Arrow /></Link>
      </div>
      <div className={s.pair}>
        {ids.map((id, i) => {
          const piece = { title: `${work.title} #${id}`, image: `https://arweave.net/${images[id - 1]}`, href: `${work.href}/${id}` }
          return (
            <div key={id}>
              {playing && html[i] ? (
                <iframe srcDoc={html[i]} sandbox="allow-scripts" referrerPolicy="no-referrer"
                  title={piece.title} className={s.panel} />
              ) : (
                <Link href={piece.href} prefetch={false} className={s.panel}><Artwork work={piece} /></Link>
              )}
              <Link className={s.piece} href={piece.href} prefetch={false}>#{id} <Arrow /></Link>
            </div>
          )
        })}
      </div>
      <div className={s.seriesControls}>
        <button type="button" className={s.play} onClick={() => {
          setError(false)
          setHtml([])
          play(!playing)
        }}>{playing ? html.length ? "Stop" : "Cancel" : "Play together"} <span aria-hidden>{playing ? "Ⅱ" : "▷"}</span></button>
        <span role="status">
          {error ? "Playback unavailable. Open a work to try it separately." : playing && !html.length ? "Loading artwork…" : ""}
        </span>
        <Stepper index={index} count={pairs.length} label="pair" onMove={delta => {
          play(false)
          setHtml([])
          setError(false)
          setIndex((index + delta + pairs.length) % pairs.length)
        }} />
      </div>
      <div className={s.seriesText}>
        <h3>Compare the <i>rhythms.</i></h3>
        <p>Pieces held in the same wallet move together. Open each piece to see who holds it.</p>
      </div>
    </section>
  )
}
