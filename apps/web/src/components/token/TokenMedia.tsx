"use client"

import { useEffect, useRef, useState } from "react"
import { useIpfsGatewayFallback } from "@/lib/use-ipfs-fallback"

const VIDEO_EXTENSIONS = [".mp4", ".mov", ".webm", ".ogv"]
const IMAGE_EXTENSIONS = [
  ".gif",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".avif",
]

type MediaKind = "video" | "image" | "html"

function extOf(url: string): string {
  const path = url.split("?")[0].split("#")[0].toLowerCase()
  const dot = path.lastIndexOf(".")
  const slash = path.lastIndexOf("/")
  return dot > slash ? path.slice(dot) : ""
}

function classify(
  url: string,
  allowHtml: boolean,
): { kind: MediaKind; ambiguous: boolean } {
  const ext = extOf(url)
  if (VIDEO_EXTENSIONS.includes(ext)) return { kind: "video", ambiguous: false }
  if (IMAGE_EXTENSIONS.includes(ext)) return { kind: "image", ambiguous: false }
  // Unknown extension. For animation_url this is almost always an HTML
  // page or an IPFS directory pointer, so iframe it; for a bare imageUrl
  // (including the placeholder fallback) it's just an image to render.
  // The bare-image guess is fragile — see the escalation note below.
  return { kind: allowHtml ? "html" : "image", ambiguous: true }
}

export function TokenMedia({
  imageUrl,
  animationUrl,
  previewUrl,
  title,
  fit = "viewport",
}: {
  imageUrl: string
  animationUrl?: string | null
  /** PND's small stored copy: on screen while the original loads, and kept if it never does. */
  previewUrl?: string | null
  title: string
  /**
   * "viewport" (default): size to intrinsic media, capped at 80vh — the
   * token-page layout. "fill": stretch to the parent box (h-full w-full),
   * for a fixed-aspect cell such as the landing hero.
   */
  fit?: "viewport" | "fill"
}) {
  const fill = fit === "fill"
  // Prefer animation_url when present — it's the dynamic version of the
  // work. Fall back to imageUrl for the static-image case. HTML rendering
  // is only allowed via animation_url so a poster-less imageUrl doesn't
  // accidentally end up in an iframe.
  const useAnimation = !!animationUrl
  const renderUrl = useAnimation ? animationUrl! : imageUrl
  const { kind: initialKind, ambiguous } = classify(renderUrl, useAnimation)

  // Some tokens stuff a video into the `image` field with no animation_url
  // and no file extension — e.g. uri() => {"image":"ipfs://<mp4 cid>"}. That
  // classifies as an image and renders a broken <img>. If the image fails to
  // load across *every* gateway, escalate to <video> before giving up. Only
  // for the ambiguous (extension-less) case, so real images that 404 on one
  // gateway still rotate through the rest as images.
  const [escalated, setEscalated] = useState(false)
  const kind: MediaKind = escalated ? "video" : initialKind

  const media = useIpfsGatewayFallback(renderUrl)
  // Fresh gateway cascade for the escalated <video>, since `media` is
  // exhausted by the time we escalate.
  const escalatedVideo = useIpfsGatewayFallback(renderUrl)
  // Poster is only used by the (non-escalated) video branch; computing it
  // unconditionally keeps hook order stable.
  const imagePoster = useIpfsGatewayFallback(imageUrl).src
  const poster = previewUrl ?? (useAnimation ? imagePoster : undefined)
  // Swap to the original once it has decoded. The preview is already the
  // right picture, so a slow or dead gateway costs sharpness, not the work.
  const [originalReady, setOriginalReady] = useState(false)
  const showPreview = !!previewUrl && kind === "image" && !originalReady

  function handleImageError() {
    // Rotate to the next gateway first; only once every gateway has failed
    // do we conclude this isn't a loadable image and try it as a video.
    if (media.onError()) return
    if (ambiguous && !escalated) setEscalated(true)
  }

  // A server-rendered <img> can fail before hydration attaches onError
  // (an extension-less video URL fails fast), so the escalation above
  // would never run. Replay the missed error on mount.
  const imgRef = useRef<HTMLImageElement>(null)
  useEffect(() => {
    if (!showPreview) return
    const original = new Image()
    original.onload = () => setOriginalReady(true)
    original.onerror = handleImageError
    original.src = media.src
    return () => { original.onload = original.onerror = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPreview, media.src])
  useEffect(() => {
    if (showPreview) return
    const img = imgRef.current
    if (img?.complete && img.naturalWidth === 0) handleImageError()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (kind === "video") {
    const v = escalated ? escalatedVideo : media
    return (
      <video
        src={v.src}
        poster={poster}
        className={fill ? "h-full w-full object-cover" : "max-h-[80vh] w-auto object-contain"}
        autoPlay
        loop
        muted
        playsInline
        controls
        onError={v.onError}
      />
    )
  }

  if (kind === "html") {
    // HTML animation_url is on-chain interactive art. Sandbox blocks the
    // iframe from same-origin access (no parent DOM, no cookies) but lets
    // its own scripts run — the standard pattern OpenSea/Zora use. The
    // viewer has no idea what aspect ratio the art expects, so default to
    // square scaled to viewport. allow="autoplay" delegates the autoplay
    // Permissions Policy so a work with sound can start audio (still subject
    // to the browser's gesture requirement — most works start on a click).
    // Sound is the work's own to control: these documents carry their own
    // play surface, and a second control over the top of it competes with
    // whatever the artist built.
    return (
      <iframe
        src={media.src}
        title={title}
        sandbox="allow-scripts"
        allow="autoplay"
        loading="lazy"
        referrerPolicy="no-referrer"
        className={
          fill
            ? "h-full w-full border-0 bg-black"
            : "aspect-square h-[80vh] max-h-[80vh] max-w-full bg-black"
        }
      />
    )
  }

  return (
    <img
      ref={imgRef}
      src={showPreview ? previewUrl! : media.src}
      fetchPriority="high"
      alt={title}
      className={fill ? "h-full w-full object-cover" : "max-h-[80vh] w-auto object-contain"}
      onError={showPreview ? () => setOriginalReady(true) : handleImageError}
    />
  )
}
