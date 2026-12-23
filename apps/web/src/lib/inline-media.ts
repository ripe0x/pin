const ALLOWED_MEDIA_TYPES = new Set([
  "image/avif",
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/svg+xml",
  "image/webp",
])

const MAX_INLINE_MEDIA_BYTES = 5 * 1024 * 1024

export type DecodedInlineMedia = {
  body: Uint8Array
  contentType: string
}

/** Decode only browser-safe image data URIs and cap memory amplification. */
export function decodeInlineMedia(uri: string): DecodedInlineMedia | null {
  // Contracts add parameters such as `;utf8` or `;charset=utf-8`.
  const match = /^data:([^;,]+)((?:;[^;,]*)*),(.*)$/is.exec(uri.trim())
  if (!match) return null

  const contentType = match[1].toLowerCase()
  if (!ALLOWED_MEDIA_TYPES.has(contentType)) return null

  try {
    const body = /;\s*base64\s*$/i.test(match[2])
      ? Uint8Array.from(Buffer.from(match[3], "base64"))
      : Uint8Array.from(Buffer.from(
          // Browsers keep a stray "%", as in an unescaped width="100%".
          decodeURIComponent(match[3].replace(/%(?![0-9a-f]{2})/gi, "%25")), "utf8"))
    if (body.byteLength === 0 || body.byteLength > MAX_INLINE_MEDIA_BYTES) {
      return null
    }
    return { body, contentType }
  } catch {
    return null
  }
}
