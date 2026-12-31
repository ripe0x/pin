/**
 * How many pixels a resize will actually decode. libvips reads a JPEG at
 * 1/2, 1/4 or 1/8 scale when the output is that much smaller, so a huge
 * JPEG costs only its reduced size in memory. Other formats decode in full.
 */
export type ImageHeader = {
  format?: string
  width?: number
  height?: number
  /** EXIF orientation. 5 to 8 swap width and height. */
  orientation?: number
}

const JPEG_SHRINKS = [8, 4, 2] as const

export function decodedPixels(header: ImageHeader, outputWidth: number): number | null {
  const { width, height, format } = header
  if (!width || !height) return null
  const pixels = width * height
  if (format !== "jpeg") return pixels
  // After a quarter turn the output width comes from the stored height.
  const across = (header.orientation ?? 1) >= 5 ? height : width
  const shrink = JPEG_SHRINKS.find((s) => across / s >= outputWidth) ?? 1
  return Math.ceil(width / shrink) * Math.ceil(height / shrink)
}
