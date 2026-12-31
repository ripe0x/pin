"use client"

import Form from "next/form"
import Link from "next/link"
import { useState } from "react"
import { artistSorts, browseHref, pageSize, platforms, workSorts, type BrowseQuery } from "@/lib/browse"
import type { GalleryWork } from "@/lib/discovery"
import { Arrow, Artwork, WorkCard } from "./Artwork"
import s from "./discovery.module.css"

type Results = {
  works: GalleryWork[]
  query: BrowseQuery
  total: number
  hasMore: boolean
  unavailable: boolean
}

type Directory = { kind: "artists" | "works"; query: BrowseQuery }

function Filters({ kind, query }: Directory) {
  const artists = kind === "artists"
  const sorts = artists ? artistSorts : workSorts
  const current = browseHref(kind, query)
  const reset = browseHref(kind, { ...query, q: "", platform: "all", sort: sorts[0][0], page: 1 })
  return (
    <Form action={`/${kind}`} prefetch={false} key={current} role="search" className={s.filters}>
      <label className={s.find}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.35" fill="none">
          <circle cx="8.5" cy="8.5" r="5.75" /><path d="m13 13 5 5" />
        </svg>
        <input type="search" name="q" aria-label={artists ? "Search artists" : "Search works"}
          placeholder={artists ? "ENS name or wallet address" : "Title, artist, contract, or token ID"}
          maxLength={128} defaultValue={query.q} autoComplete="off" />
      </label>
      <details open={query.platform !== "all" || query.sort !== sorts[0][0]}>
        <summary>Filters</summary>
        <div>
          <select name="platform" aria-label="Platform" defaultValue={query.platform}>
            {platforms.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select name="sort" aria-label="Sort by" defaultValue={query.sort}>
            {sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      </details>
      <button type="submit">Search</button>
      {reset !== current && <Link href={reset} prefetch={false}>Reset</Link>}
    </Form>
  )
}

function Pagination({ kind, query, total, hasMore }: Directory & Pick<Results, "total" | "hasMore">) {
  const last = Math.ceil(total / pageSize)
  if (last <= 1 || query.page > last) return null
  return (
    <nav aria-label="Pagination" className={s.pages}>
      {query.page > 1 && (
        <Link href={browseHref(kind, { ...query, page: query.page - 1 })} prefetch={false} rel="prev">
          <Arrow angle={180} /> Previous
        </Link>
      )}
      <span aria-current="page">Page {query.page} of {last.toLocaleString("en-US")}</span>
      {hasMore && (
        <Link href={browseHref(kind, { ...query, page: query.page + 1 })} prefetch={false} rel="next">
          Next <Arrow />
        </Link>
      )}
    </nav>
  )
}

function Empty({ kind, query, unavailable }: Directory & { unavailable: boolean }) {
  return (
    <p className={s.searchHint} role="status">
      {unavailable ? (
        <>Couldn’t load {kind}. <a href={browseHref(kind, query)}>Try again</a></>
      ) : query.page > 1 ? (
        <>No {kind} on this page. <Link href={browseHref(kind, { ...query, page: 1 })} prefetch={false}>Go to page 1</Link></>
      ) : query.q ? (
        <span>
          No {kind} match “<bdi>{query.q}</bdi>”. Check the spelling
          {query.platform !== "all" && <>, <Link href={browseHref(kind, { ...query, platform: "all", page: 1 })} prefetch={false}>search every platform</Link></>}
          {" "}or{" "}
          {kind === "works"
            ? <Link href={browseHref("artists", { q: query.q, platform: "all", sort: artistSorts[0][0], page: 1 })} prefetch={false}>search artists instead</Link>
            : <Link href={browseHref("works", { q: query.q, platform: "all", sort: workSorts[0][0], page: 1 })} prefetch={false}>search works instead</Link>}.
        </span>
      ) : query.platform !== "all" ? `No ${kind} on this platform yet.` : `No ${kind} yet.`}
    </p>
  )
}

export function Artists({ works, query, total, hasMore, unavailable }: Results) {
  const [selected, select] = useState<string>()
  const preview = works.find(work => work.artist?.href === selected) ?? works.find(work => work.image) ?? works[0]
  const term = query.q.toLowerCase()
  // Anyone can open a profile, including addresses outside the directory.
  const direct = /^0x[a-f0-9]{40}$/.test(term) || /^[^\s/%.\\?#]+(?:\.[^\s/%.\\?#]+)+$/.test(term)
  return (
    <div className={s.directory}>
      <div>
        <header className={s.pageTitle}>
          <h1>Artists</h1>
          {!unavailable && total > 0 && <span role="status">{total.toLocaleString("en-US")} {total === 1 ? "artist" : "artists"}</span>}
        </header>
        <Filters kind="artists" query={query} />
        {!unavailable && !works.length && (
          <p className={s.scope}>This directory includes artists with indexed work who use PND auction houses, Catalog, or Surface.</p>
        )}
        {direct && !works.some(work => work.artist?.address === term || work.artist?.name.toLowerCase() === term) && (
          <Link href={`/artist/${encodeURIComponent(term)}`} prefetch={false} className={s.searchHint}>
            <span>Open profile for <bdi>{query.q}</bdi></span> <Arrow />
          </Link>
        )}
        {!works.length ? (
          (!direct || unavailable) && <Empty kind="artists" query={query} unavailable={unavailable} />
        ) : (
          <ul>
            {works.map(work => {
              const artist = work.artist!
              const wallet = artist.address && `${artist.address.slice(0, 6)}…${artist.address.slice(-4)}`
              return (
                <li key={artist.href}>
                  <Link
                    className={s.artistRow}
                    data-active={preview?.artist?.href === artist.href}
                    href={artist.href}
                    prefetch={false}
                    onMouseEnter={() => select(artist.href)}
                    onFocus={() => select(artist.href)}
                  >
                    <span className={s.mobileArt} aria-hidden="true">
                      {work.image && <Artwork work={work} width={160} />}
                    </span>
                    <span><bdi>{artist.name}</bdi>
                      {wallet && artist.name !== wallet && <small>{wallet}</small>}
                    </span>
                    <span className={s.round}><Arrow /></span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
        {!unavailable && <Pagination kind="artists" query={query} total={total} hasMore={hasMore} />}
      </div>
      {preview?.artist && (
        <Link href={preview.href} prefetch={false} key={preview.href} className={s.preview}>
          <div><Artwork work={preview} priority /></div>
          <span>
            {preview.href !== preview.artist.href && <i>{preview.title}</i>}
            <bdi>{preview.artist.name}</bdi><Arrow />
          </span>
        </Link>
      )}
    </div>
  )
}

export function Works({ works, query, total, hasMore, unavailable }: Results) {
  return (
    <div className={s.works}>
      <header className={s.pageTitle}>
        <h1>Works</h1>
        {!unavailable && total > 0 && <span role="status">{total.toLocaleString("en-US")} {total === 1 ? "work" : "works"}</span>}
      </header>
      <Filters kind="works" query={query} />
      {!works.length ? <Empty kind="works" query={query} unavailable={unavailable} /> : (
        <Wall works={works} key={browseHref("works", query)} />
      )}
      {!unavailable && <Pagination kind="works" query={query} total={total} hasMore={hasMore} />}
    </div>
  )
}

function Wall({ works }: { works: GalleryWork[] }) {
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
  )
}
