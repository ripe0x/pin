"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { httpsLink, selected, type ArtistPage, type PageWork } from "@/lib/artist-page"
import { Art, Still } from "./Art"
import { Icon, Panel } from "./PageChrome"
import "./folio.css"

export { Still }

const pad = (n: number) => String(n).padStart(2, "0")

export function Folio({
  page,
  mini = false,
  preview = false,
  editorial = false,
}: {
  page: ArtistPage
  mini?: boolean
  preview?: boolean
  editorial?: boolean
}) {
  const list = selected(page)
  const [chosen, choose] = useState("")
  const [zoom, expand] = useState(false)
  const [playing, play] = useState("")
  const [share, report] = useState("Copy artist link")
  const touch = useRef<number | null>(null)
  const index = Math.max(
    0,
    list.findIndex((w) => w.id === chosen),
  )
  const work = list[index]
  const multi = list.length > 1
  const active = work && playing === work.id
  const move = (n: number) => {
    choose(list[(n + list.length) % list.length].id)
    play("")
  }

  useEffect(() => {
    if (!multi || mini || preview) return
    function onKey(e: KeyboardEvent) {
      if (
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        document.querySelector("dialog[open]:not(:has(.artFocus))") ||
        (e.target as HTMLElement)?.closest("input,textarea,video,summary")
      )
        return
      if (e.key === "ArrowRight") move(index + 1)
      if (e.key === "ArrowLeft") move(index - 1)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })
  if (!work)
    return (
      <div className="blankPage">
        <h2>Select a work to preview your page.</h2>
      </div>
    )
  const website = httpsLink(page.url),
    extra = httpsLink(page.extra)
  const canPlay = work.program || work.programUrl || work.video
  const nameStyle = /\S{17}/.test(page.name) ? "longName" : /\S{14}/.test(page.name) ? "mediumName" : ""
  const origin = editorial ? "Work description" : "Artist’s note"
  const title = work.title || "Untitled"
  const gallery = (
    <section className={`folioLead${multi ? "" : " one"}${active && !work.video ? " isCode" : ""}`}>
      <div className="folioIdentity">
        {!mini && !preview && (
          <Link className="backlink" href="/artists">
            <Icon name="arrow" angle={180} />
            All artists
          </Link>
        )}
        <h1 className={nameStyle}>{page.name.trim() || "Artist name"}</h1>
        {(website || extra) && (
          <div className="folioLinks">
            {website && (
              <a href={website} target="_blank" rel="noreferrer">
                {new URL(website).hostname}
                <Icon name="open" />
              </a>
            )}
            {extra && (
              <a href={extra} target="_blank" rel="noreferrer">
                {page.label.trim() || new URL(extra).hostname}
                <Icon name="open" />
              </a>
            )}
          </div>
        )}
        {page.statement && <p className="statement">{page.statement}</p>}
      </div>
      <figure className="folioStage">
        <div
          className="folioMount"
          onTouchStart={(e) => {
            touch.current = e.touches[0]?.clientX ?? null
          }}
          onTouchEnd={(e) => {
            if (touch.current === null || !multi) return
            const distance = touch.current - e.changedTouches[0].clientX
            if (Math.abs(distance) > 55) move(index + Math.sign(distance))
            touch.current = null
          }}
        >
          {active ? (
            !zoom && <Art key={work.id} work={work} play />
          ) : (
            <button className="folioZoom" aria-label={`Enlarge ${title}`} onClick={() => expand(true)}>
              <Still work={work} />
            </button>
          )}
          <button aria-label="View art only" className="folioExpand ic" onClick={() => expand(true)}>
            <Icon name="zoom" />
          </button>
        </div>
        <figcaption className="folioLine" aria-live="polite">
          {work.url && !mini ? (
            <a className="folioTitle" href={work.url}>
              <span>{title}</span>
              <Icon name="arrow" />
            </a>
          ) : (
            <span>{title}</span>
          )}
          {canPlay && (
            <button className="textAction" onClick={() => play(active ? "" : work.id)}>
              {active ? "Show still" : "Play work"}
            </button>
          )}
        </figcaption>
      </figure>
      <div className="folioMiddle">
        {work.text && (
          <div className="pieceWords">
            <small>{origin}</small>
            <blockquote>{work.text}</blockquote>
          </div>
        )}
        {page.address === "anton-dubrovin" && (
          <a href="/mint/form-of-solitude">
            View collection <Icon name="arrow" />
          </a>
        )}
        {multi && (
          <div className="folioThumbs" role="group" aria-label="Selected works">
            {list.map((w, i) => (
              <button
                key={w.id}
                aria-label={`Show ${w.title}`}
                aria-pressed={i === index}
                onClick={() => move(i)}
              >
                <Still work={w} />
              </button>
            ))}
          </div>
        )}
      </div>
      {!mini && (
        <div className="folioFoot">
          {multi && (
            <div className="countMove">
              <span>
                {pad(index + 1)} <em>/</em> {pad(list.length)}
              </span>
              <button className="ic" aria-label="Previous work" onClick={() => move(index - 1)}>
                <Icon name="arrow" angle={180} />
              </button>
              <button className="ic" aria-label="Next work" onClick={() => move(index + 1)}>
                <Icon name="arrow" />
              </button>
            </div>
          )}
          {!preview && (
            <div className="creditActions">
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(location.href)
                    report("Link copied")
                  } catch {
                    report("Copy the address above")
                  }
                }}
              >
                {share}
                <Icon name="open" />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
  return (
    <div className={mini ? "miniFolio" : "artistPage"}>
      {gallery}
      {zoom && (
        <Panel title={title} close={() => expand(false)} wide>
          <div className="artFocus">
            <Art key={work.id} work={work} play={active} />
            {multi && (
              <div>
                <button className="ic" aria-label="Previous artwork" onClick={() => move(index - 1)}>
                  <Icon name="arrow" angle={180} />
                </button>
                {canPlay && (
                  <button onClick={() => play(active ? "" : work.id)}>
                    {active ? "Show still" : "Play work"}
                  </button>
                )}
                <button className="ic" aria-label="Next artwork" onClick={() => move(index + 1)}>
                  <Icon name="arrow" />
                </button>
              </div>
            )}
            {!multi && canPlay && (
              <div>
                <button onClick={() => play(active ? "" : work.id)}>
                  {active ? "Show still" : "Play work"}
                </button>
              </div>
            )}
          </div>
        </Panel>
      )}
    </div>
  )
}
