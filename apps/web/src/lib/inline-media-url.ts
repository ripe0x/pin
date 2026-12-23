import { SITE_URL } from "@pin/shared"

/**
 * URL that serves a token's inline `data:` image outside page HTML.
 *
 * Bitmaps are marked so grids can resize them. SVGs stay unmarked: the
 * resizer would flatten their animation, fonts and embedded HTML.
 */
export function inlineMediaUrl(contract: string, tokenId: string, uri: string): string {
  const path = `/api/media/token/${encodeURIComponent(contract)}/${encodeURIComponent(tokenId)}`
  return /^data:image\/(?!svg)/i.test(uri) ? `${path}?bitmap` : path
}

/** Public address of a resizable inline image, or null for anything else. */
export function publicInlineBitmap(src: string): string | null {
  return src.startsWith("/api/media/token/") && src.endsWith("?bitmap")
    ? SITE_URL + src.slice(0, -"?bitmap".length)
    : null
}
