"use client"

import { useThumbnailMedia } from "@/lib/use-thumbnail-media"

export function RowThumb({ url, alt }: { url: string; alt: string }) {
  const { kind, imgSrc, imgRef, onImgError, videoSrc, onVideoError } =
    useThumbnailMedia(url, 160)
  if (kind === "failed") return null
  if (kind === "video") {
    return (
      <video
        src={videoSrc}
        className="h-full w-full object-cover"
        muted
        playsInline
        preload="metadata"
        onError={onVideoError}
      />
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={imgRef}
      src={imgSrc}
      alt={alt}
      className="h-full w-full object-cover"
      loading="lazy"
      onError={onImgError}
    />
  )
}
