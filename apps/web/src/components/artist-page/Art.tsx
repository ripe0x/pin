"use client"

import { useThumbnailDemand } from "@/lib/use-thumbnail-demand"
import { useEffect, useState } from "react"
import { loadProgram, type PageWork } from "@/lib/artist-page"
import { useOptimizedImage } from "@/lib/use-optimized-image"
import { galleryDocument } from "@/lib/gallery-export-program"

// `width` is the resize target: the main work by default, less in a strip.
export function Still({ work, width = 1600 }: { work: PageWork; width?: number }) {
  return <Picture key={work.img} work={work} width={width} />
}

function Picture({ work, width }: { work: PageWork; width: number }) {
  const { src, onError, ref, failed } = useOptimizedImage(work.img, width)
  const thumbnailRef = useThumbnailDemand(work.thumbnailKey, ref)
  return work.img && !failed ? (
    <img ref={thumbnailRef} alt={work.title} src={src} onError={onError} referrerPolicy="no-referrer" />
  ) : (
    <span ref={thumbnailRef} className="still-missing">{work.video ? "Video" : "Preview unavailable"}</span>
  )
}

export function Art({ work, play }: { work: PageWork; play: boolean }) {
  const videoRef = useThumbnailDemand(work.thumbnailKey)
  const [html, set] = useState<string | null>()
  useEffect(() => {
    if (!play || work.video) return
    let current = true
    loadProgram(work)
      .then((data) => {
        if (current) set(data ? galleryDocument(data) : null)
      })
      .catch(() => {
        if (current) set(null)
      })
    return () => {
      current = false
    }
  }, [play, work])
  if (!play) return <Still work={work} />
  if (work.video)
    return <video ref={videoRef} controls playsInline autoPlay muted src={work.video} poster={work.img || undefined} />
  if (!html)
    return (
      <span role="status">{html === null ? "Could not load this program." : "Loading artwork…"}</span>
    )
  return <iframe referrerPolicy="no-referrer" title={work.title} sandbox="allow-scripts" srcDoc={html} />
}
