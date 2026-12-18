"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useGeneratedArt } from "@/components/collections/homage/synthetic-punk"
import type { GalleryWork } from "@/lib/discovery"
import { galleryDocument } from "@/lib/gallery-export-program"
import { images } from "@/lib/solitude-gallery"
import { Arrow, Artwork, Credit, Stepper } from "./Artwork"
import s from "./discovery.module.css"

/**
 * The same work shown as it appears on PND and on the artist's own site. The
 * views differ in address and in who leads the page, not in color. The own
 * site address is a placeholder: PND does not set up domains.
 */
const parts = ["Your page", "Bidding", "Your address", "File pins"]

export function Ownership() {
  const [offline, setOffline] = useState(false)
  return (
    <>
      <div className={s.toolsIntro}>
        <h1>Every platform can close.<br /><i>PND included.</i></h1>
        <div>
          <p>Your contracts stay onchain either way. What closes is everything around them: your page, the bidding, the address collectors know and the pins that keep your files online. PND helps you own those too.</p>
          <label className={s.offline}>
            <input type="checkbox" checked={offline} onChange={event => setOffline(event.target.checked)} />
            Take the platform offline
          </label>
        </div>
      </div>
      <div className={s.layers} data-offline={offline}>
        <div>
          <h2>On a platform <small>PND included</small></h2>
          <p className={s.layerLabel}>The platform <span aria-live="polite">{offline ? "Offline" : ""}</span></p>
          <ul className={s.borrowed}>{parts.map(part => <li key={part}>{part}</li>)}</ul>
        </div>
        <div>
          <h2><i>Artist owned</i></h2>
          <p className={s.layerLabel}>You</p>
          <ul className={s.owned}>{parts.map(part => <li key={part}>{part}</li>)}</ul>
        </div>
        <p className={s.base}><b>Your contracts</b><span>Onchain either way</span></p>
        <div className={s.terms}>
          <dl><dt>Setup</dt><dd>Sign in</dd><dt>Upkeep</dt><dd>The platform</dd><dt>Found by</dt><dd>The platform&rsquo;s collectors</dd></dl>
          <Link href="/studio/page-editor">Start on PND <Arrow /></Link>
        </div>
        <div className={s.terms}>
          <dl><dt>Setup</dt><dd>Deploy the template</dd><dt>Upkeep</dt><dd>You</dd><dt>Found by</dt><dd>People you send there</dd></dl>
          <Link href="/sites">Set up your site <Arrow /></Link>
        </div>
      </div>
      <div className={s.toolsClose}>
        <p>Start on PND. <i>Own the rest when you&rsquo;re ready.</i></p>
        <p>PND started after Foundation announced it was closing. <Link href="/about">Why PND exists</Link></p>
      </div>
    </>
  )
}

export function Notes({ works }: { works: GalleryWork[] }) {
  const [index, setIndex] = useState(0)
  const work = works[index] ?? works[0]
  if (!work?.note || !work.artist) return null
  return (
    <section className={s.section}>
      <div className={s.head}>
        <h2>Artist notes</h2>
        <Link href="/artists">All artists <Arrow /></Link>
      </div>
      <div className={s.pair}>
        <Link href={work.href} prefetch={false} className={s.noteArt} key={work.href}>
          <Artwork work={work} />
        </Link>
        <div className={s.quote}>
          <div aria-live="polite">
            <blockquote cite={work.artist.address ? work.artist.href : work.href} data-long={work.note.length > 120}>“{work.note}”</blockquote>
            <Credit artist={work.artist} />
            <Link href={work.href} prefetch={false}>On <i>{work.title}</i> <Arrow /></Link>
          </div>
          <Stepper label="artist note" index={index} count={works.length}
            onMove={delta => setIndex((index + delta + works.length) % works.length)} />
        </div>
      </div>
    </section>
  )
}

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
        <h3>Works in one wallet <i>move together.</i></h3>
        <p>Each piece has its own shape and colour. Pieces held in the same wallet share a rhythm.</p>
      </div>
    </section>
  )
}

export function Homage({ work }: { work: GalleryWork }) {
  const [seed, setSeed] = useState(1)
  const a = useGeneratedArt(seed, 0, 960)
  const b = useGeneratedArt(seed + 1, 0, 960)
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
        {[a, b].map(({ src }, i) => (
          <div key={i} className={s.panel}>
            {src && <Artwork work={{ ...work, image: src, title: `Colour study ${seed + i}` }} />}
          </div>
        ))}
      </div>
      <div className={s.seriesControls}>
        <button type="button" className={s.play} onClick={() => setSeed(seed + 2)}>New pair <Arrow /></button>
        <span>Generated studies</span>
      </div>
      <div className={s.seriesText}>
        <h3>One structure, <i>10,000 palettes.</i></h3>
        <p>Each work translates the colours of one CryptoPunk into nested squares. Try different palettes with the collection’s preview tool.</p>
      </div>
    </section>
  )
}
