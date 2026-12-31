/**
 * Wraps an image URL with the weserv.nl image proxy to serve a resized
 * WebP variant. Cuts grid-tile bytes by ~95% vs. raw IPFS originals.
 *
 * Proxies known public gateways and PND's own inline bitmaps. `data:` URLs,
 * onchain SVG renderers, video files, and unfamiliar hosts pass through
 * unchanged. See `useOptimizedImage` for what happens when weserv fails.
 *
 * Arweave is the exception: weserv can't resolve arweave.net and blocks some
 * of the other gateways, so PND resizes those at `/api/media/arweave`.
 */

import { extractArweavePath } from "@pin/shared"
import { publicInlineBitmap } from "./inline-media-url"
import { isVideoUrl } from "./media-url"

const PROXYABLE_HOST_SUFFIXES = [
  "nftstorage.link",
  "dweb.link",
  "ipfs.filebase.io",
  "gateway.pinata.cloud",
  "ipfs.io",
  "w3s.link",
  "cloudflare-ipfs.com",
  "nft-cdn.alchemy.com",
  "euc.li",
]

/** The sizes PND stores for Arweave. Few, so the CDN is asked to keep few. */
export const ARWEAVE_WIDTHS = [200, 400, 800, 1600] as const
export const SHARE_WIDTH = 1200

/** PND's resized copy of an Arweave image, or null for any other source. */
export function arweaveImageUrl(src: string, width: number): string | null {
  const path = extractArweavePath(src)
  if (!path) return null
  const size =
    width === SHARE_WIDTH ? width : ARWEAVE_WIDTHS.find((w) => w >= width) ?? ARWEAVE_WIDTHS[3]
  return `/api/media/arweave/${size}/${path}`
}

export function optimizeImageUrl(src: string, width = 800): string {
  const inline = publicInlineBitmap(src)
  src = inline ?? src
  if (!src.startsWith("http")) return src
  if (isVideoUrl(src)) return src
  const arweave = arweaveImageUrl(src, width === SHARE_WIDTH ? width + 1 : width)
  if (arweave) return arweave
  let u: URL
  try {
    u = new URL(src)
  } catch {
    return src
  }
  const proxyable = inline || PROXYABLE_HOST_SUFFIXES.some((h) => u.hostname.endsWith(h))
  if (!proxyable) return src
  const target = `${u.hostname}${u.pathname}${u.search}`
  return `https://images.weserv.nl/?url=${encodeURIComponent(target)}&w=${width}&output=webp&q=80&we=1`
}
