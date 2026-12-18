"use client"

import Link from "next/link"
import { useRef, useState } from "react"
import { useArtistSearch } from "@/components/useArtistSearch"
import { artistDirectory, type GalleryWork } from "@/lib/discovery"
import { Arrow, Artwork, WorkCard } from "./Artwork"
import s from "./discovery.module.css"

export function Artists({ works }: { works: GalleryWork[] }) {
  const result = useRef<HTMLAnchorElement>(null)
  const { query, setQuery, submit } = useArtistSearch()
  const [selected, select] = useState(works.find(w => w.href === "/mint/form-of-solitude")?.artist?.href ?? works[0]?.artist?.href)
  const term = query.trim().toLowerCase()
  const direct = /^0x[a-f0-9]{40}$/.test(term) || /^[^\s/%.]+(?:\.[^\s/%.]+)+$/.test(term)
  const matches = artistDirectory(works, term)
  // A display name can resemble someone else's ENS. Only match verified aliases here.
  const destination = direct
    ? matches.find(({ artist }) => artist.href.toLowerCase() === "/artist/" + term || artist.ens?.toLowerCase() === term)
    : term && matches.length === 1 ? matches[0] : undefined
  const preview = matches.find(a => a.artist.href === selected) ?? matches[0]
  return (
    <div className={s.directory}>
      <div>
        <header className={s.pageTitle}>
          <h1>Artists</h1>
          <form role="search" className={s.find} onSubmit={e => {
            if (direct && !destination) return submit(e)
            e.preventDefault()
            result.current?.click()
          }}>
            <button type="submit" aria-label="Find artist profile">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.35" fill="none">
                <circle cx="8.5" cy="8.5" r="5.75" /><path d="m13 13 5 5" />
              </svg>
            </button>
            <input type="search" aria-label="Find an artist" placeholder="Find an artist" autoComplete="off"
              value={query} onChange={e => setQuery(e.target.value)} />
          </form>
        </header>
        <ul>
          {matches.map(({ artist, ...work }) => (
            <li key={artist.href}>
              <Link
                className={s.artistRow}
                ref={artist === destination?.artist ? result : undefined}
                data-active={preview?.artist.href === artist.href}
                href={artist.href}
                prefetch={false}
                onMouseEnter={() => select(artist.href)}
                onFocus={() => select(artist.href)}
              >
                <span className={s.mobileArt} aria-hidden="true"><Artwork work={work} /></span>
                <span><bdi>{artist.name}</bdi>
                  {artist.address && !artist.name.includes("…") && (
                    <small>{artist.address.slice(0, 6)}…{artist.address.slice(-4)}</small>
                  )}
                </span>
                <span className={s.round}><Arrow angle={artist.href.startsWith("/") ? 0 : -45} /></span>
              </Link>
            </li>
          ))}
        </ul>
        {direct && !destination ? (
          <Link href={`/artist/${encodeURIComponent(term)}`} prefetch={false} className={s.searchHint}>
            Open profile for {query.trim()} <Arrow />
          </Link>
        ) : (
          <p className={s.searchHint} role="status">
            {matches.length ? "Search by name, ENS or wallet address." : "No matching artists. Try an ENS name or wallet address."}
          </p>
        )}
      </div>
      {preview && (
        <Link href={preview.href} prefetch={false} key={preview.href} className={s.preview}>
          <div><Artwork work={preview} priority /></div>
          <span><i>{preview.title}</i><bdi>{preview.artist.name}</bdi><Arrow /></span>
        </Link>
      )}
    </div>
  )
}

export function Works({ works }: { works: GalleryWork[] }) {
  const [wall, setWall] = useState(true)
  const [ratios, setRatios] = useState<Record<string, number>>({})
  const ratio = (work: GalleryWork) => ratios[work.href] ?? work.ratio ?? 1
  const rows: GalleryWork[][] = []
  let total = 0
  for (const work of works) {
    if (!total || ratio(work) > 2.5) {
      rows.push([])
      total = 0
    }
    rows[rows.length - 1].push(work)
    total += ratio(work)
    if (total >= 3.23 || ratio(work) > 2.5) total = 0
  }

  return (
    <div className={s.works}>
      <header className={s.pageTitle}>
        <h1>All works</h1>
        <div className={s.toggle}>
          <button type="button" aria-pressed={wall} onClick={() => setWall(true)}>Wall</button>
          <button type="button" aria-pressed={!wall} onClick={() => setWall(false)}>Index</button>
          <Link href="/">
            <svg aria-hidden="true" width="19" height="15" viewBox="0 0 19 15" stroke="currentColor" strokeWidth="1.3" fill="none">
              <rect x="2" y="2" width="15" height="11" />
            </svg>
            Gallery
          </Link>
        </div>
      </header>
      {wall ? (
        <div className={s.wall}>
          {rows.map(row => (
            <div key={row[0].href} className={s.wallRow}>
              {row.map(work => (
                <div key={work.href} style={{ flex: ratio(work) }}>
                  <WorkCard work={work} ratio={ratio(work)} onRatio={value => {
                    if (Math.abs(value - ratio(work)) > 0.01) {
                      setRatios(old => ({ ...old, [work.href]: value }))
                    }
                  }} />
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className={s.index}>
          {works.map(work => <WorkCard work={work} key={work.href} />)}
        </div>
      )}
    </div>
  )
}
