"use client"

import { useInfiniteQuery } from "@tanstack/react-query"
import Link from "next/link"
import { Artwork } from "@/components/media/Artwork"
import type { GalleryPage } from "@/lib/artist-queries"
import { MAX_WORKS, toggleWork, workKey, type Work } from "@/lib/tbd-draft"
import styles from "./tbd.module.css"

function Tile({ item }: { item: Work }) {
  return <>
    <div className={styles.media}>
      <Artwork media={{ kind: "image", src: item.imageUrl, width: null, height: null }} alt="" className="w-full h-full object-contain" />
    </div>
    <span>{item.title}</span>
  </>
}

export function SelectedWorks({ works }: { works: Work[] }) {
  if (!works.length) return null
  return <section>
    <h3>Previous work</h3>
    <div className={styles.tiles}>
      {works.map(item => <Link key={workKey(item)} prefetch={false}
        href={`${item.surface ? "/collections" : ""}/${item.contract}/${item.tokenId}`}>
        <Tile item={item} />
      </Link>)}
    </div>
  </section>
}

export function PreviousWork({ address, works, onChange }: {
  address: string
  works: Work[]
  onChange: (works: Work[]) => void
}) {
  const gallery = useInfiniteQuery({
    queryKey: ["artist-tokens", address.toLowerCase()],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }): Promise<GalleryPage> => {
      const response = await fetch(`/api/artist/${address}/tokens?page=${pageParam}&pageSize=24`, { signal })
      if (!response.ok) throw new Error("Gallery unavailable")
      const data = await response.json()
      if (data.address.toLowerCase() !== address.toLowerCase() || data.page !== pageParam) {
        throw new Error("Unexpected gallery")
      }
      return data
    },
    getNextPageParam: last => last.hasMore ? last.page + 1 : undefined,
    staleTime: 60_000,
    retry: 1,
  })

  const items = new Map<string, Work>()
  for (const page of gallery.data?.pages ?? []) {
    for (const { contract, tokenId, title, imageUrl, surface } of page.tokens) {
      const item = { contract, tokenId, title, imageUrl, surface: Boolean(surface) }
      items.set(workKey(item), item)
    }
  }
  // Keep picks from later pages visible on reopen without moving tiles on click.
  const older = works.filter(item => !items.has(workKey(item)))
  const picked = new Set(works.map(workKey))

  return <section className={styles.picker}>
    <h3>Previous work <small>{works.length ? `${works.length} of ${MAX_WORKS}` : "Optional"}</small></h3>
    <p>Select up to four works from your gallery.</p>
    {older.map(item => <button key={workKey(item)} className={styles.link}
      onClick={() => onChange(toggleWork(works, item))}>Remove {item.title}</button>)}
    {items.size > 0 && <div className={styles.tiles}>
      {Array.from(items, ([key, item]) => <button type="button" key={key}
        aria-pressed={picked.has(key)}
        disabled={!picked.has(key) && works.length >= MAX_WORKS}
        onClick={() => onChange(toggleWork(works, item))}>
        <Tile item={item} />
      </button>)}
    </div>}
    {gallery.isFetching ? <p role="status">Loading your work…</p>
      : gallery.isError ? <p role="alert">Couldn’t load your gallery. <button className={styles.link}
        onClick={() => gallery.isFetchNextPageError ? gallery.fetchNextPage() : gallery.refetch()}>Try again</button></p>
      : gallery.hasNextPage ? <button className={styles.link} onClick={() => gallery.fetchNextPage()}>Show more</button>
      : !items.size && <Link href={`/studio/${address}/catalog`} className={styles.link}>Import work into Studio</Link>}
  </section>
}
