import type { Metadata } from "next"
import { SITE_TITLE, SITE_URL } from "@pin/shared"
import { publicInlineBitmap } from "./inline-media-url"
import { SHARE_WIDTH, arweaveImageUrl } from "./optimize-image-url"

const DEFAULT_IMAGE = "/opengraph-image"

/**
 * Title, description, canonical URL and share card for a public page.
 *
 * Next replaces the whole `openGraph` object when a page sets its own, which
 * drops the site image, so every page builds its card here instead.
 */
export function pageMetadata({ title, shareTitle = title, description, path, image }: {
  title: string
  shareTitle?: string
  description: string
  path: string
  image?: string | null
}) {
  const images = [{ url: image || DEFAULT_IMAGE, alt: shareTitle }]
  return {
    title,
    description,
    alternates: { canonical: SITE_URL + path },
    openGraph: { title: shareTitle, description, url: SITE_URL + path, siteName: SITE_TITLE, type: "website", images },
    twitter: { card: "summary_large_image", title: shareTitle, description, images },
  } satisfies Metadata
}

/**
 * An artwork as a share image. Social sites reject SVG, embedded images and
 * very large files, so everything goes through the resizer as a JPEG.
 * `inlinePath` is the route that serves the image when it is embedded.
 */
export function shareImage(src: string | null | undefined, inlinePath?: string): string | null {
  if (!src) return null
  let url = src.startsWith("data:") ? inlinePath && SITE_URL + inlinePath : publicInlineBitmap(src) ?? src
  if (!url) return null
  if (url.startsWith("/")) url = SITE_URL + url
  if (!url.startsWith("https://")) return null
  const arweave = arweaveImageUrl(url, SHARE_WIDTH)
  if (arweave) return SITE_URL + arweave
  return `https://images.weserv.nl/?url=${encodeURIComponent(url.slice("https://".length))}&w=1200&output=jpg&q=85&bg=f9f9f7&we=1`
}

/** Collapse whitespace and trim a long artist description for search results. */
export function summary(text: string | null | undefined, fallback: string): string {
  const clean = text?.replace(/\s+/g, " ").trim()
  if (!clean) return fallback
  return clean.length <= 200 ? clean : clean.slice(0, 199).trimEnd() + "…"
}
