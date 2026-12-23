"use client"

import { useThumbnailDemand } from "@/lib/use-thumbnail-demand"
import Link from "next/link"
import { useEffect, useState } from "react"
import type { GalleryArtist, GalleryWork } from "@/lib/discovery"
import { useThumbnailMedia } from "@/lib/use-thumbnail-media"
import s from "./discovery.module.css"

type MediaProps = {
  work: GalleryWork
  priority?: boolean
  /** Resize target for small placements. */
  width?: number
  onRatio?: (ratio: number) => void
  onUnavailable?: () => void
}

export function Artwork(props: MediaProps) {
  if (!props.work.image) return <span className={s.missing}>Preview unavailable</span>
  return <Media key={props.work.image} {...props} />
}

function Media({ work, priority, width, onRatio, onUnavailable }: MediaProps) {
  const media = useThumbnailMedia(work.image, width ?? (priority ? 1600 : 960))
  const thumbnailRef = useThumbnailDemand(work.thumbnailKey, media.imgRef)
  const [failed, setFailed] = useState(false)
  const missing = failed || media.kind === "failed"
  useEffect(() => {
    if (missing) onUnavailable?.()
  }, [missing, onUnavailable])

  useEffect(() => {
    const img = media.imgRef.current
    if (img?.complete && img.naturalWidth && img.naturalHeight) {
      onRatio?.(img.naturalWidth / img.naturalHeight)
    }
  }, [media.imgRef, media.imgSrc, onRatio])

  if (missing) return <span ref={thumbnailRef} className={s.missing}>Preview unavailable</span>
  if (work.video || media.kind === "video") {
    return (
      <video
        ref={thumbnailRef}
        className={s.image}
        src={media.videoSrc}
        aria-label={work.title}
        playsInline
        muted
        preload="metadata"
        onLoadedMetadata={({ currentTarget: v }) => {
          if (v.videoWidth && v.videoHeight) onRatio?.(v.videoWidth / v.videoHeight)
        }}
        onError={() => {
          const rotated: unknown = media.onVideoError()
          if (rotated === false || (!media.imgSrc.includes("/ipfs/") && !media.imgSrc.includes("arweave.net"))) setFailed(true)
        }}
      />
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={s.image}
      ref={thumbnailRef}
      src={media.imgSrc}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"}
      alt={work.title}
      draggable={false}
      onError={media.onImgError}
      onLoad={({ currentTarget: img }) => {
        if (img.naturalWidth && img.naturalHeight) onRatio?.(img.naturalWidth / img.naturalHeight)
      }}
    />
  )
}

export function Credit({ artist }: { artist: GalleryArtist }) {
  const id = artist.address && `${artist.address.slice(0, 6)}…${artist.address.slice(-4)}`
  return (
    <Link href={artist.href} prefetch={false} className={s.credit} title={artist.address}>
      <bdi>{artist.name}</bdi>
      {id && artist.name !== id && <small>{id}</small>}
      <Arrow angle={artist.href.startsWith("/") ? 0 : -45} />
    </Link>
  )
}

export function Arrow({ angle = 0 }: { angle?: number }) {
  return (
    <svg aria-hidden="true" width="1.15em" height="1.15em" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.45" style={{ transform: `rotate(${angle}deg)` }}>
      <path d="M3 12h17m-8-8 8 8-8 8" />
    </svg>
  )
}

export function Stepper({ index, count, onMove, label }: {
  index: number
  count: number
  onMove: (delta: number) => void
  label: string
}) {
  if (count < 2) return null
  return (
    <div className={s.stepper}>
      <span>{String(index + 1).padStart(2, "0")} <span>/</span> {String(count).padStart(2, "0")}</span>
      <button type="button" aria-label={`Previous ${label}`} onClick={() => onMove(-1)}><Arrow angle={180} /></button>
      <button type="button" aria-label={`Next ${label}`} onClick={() => onMove(1)}><Arrow /></button>
    </div>
  )
}

export function WorkCard({ work, ratio, onRatio }: { work: GalleryWork; ratio?: number; onRatio?: (ratio: number) => void }) {
  return (
    <article className={s.card}>
      <Link prefetch={false} className={s.cardLink} href={work.href}>
        <div className={s.cardImage} style={{ aspectRatio: ratio }} aria-hidden="true"><Artwork work={work} onRatio={onRatio} /></div>
        <span>{work.title}</span>
      </Link>
      {work.artist && <Credit artist={work.artist} />}
      {work.auction && (
        <>
          {!work.artist && <span>Seller · {work.auction.seller}</span>}
          <small>{work.auction.hasBid ? "Current bid" : "Reserve"} · {work.auction.price} ETH</small>
        </>
      )}
    </article>
  )
}
