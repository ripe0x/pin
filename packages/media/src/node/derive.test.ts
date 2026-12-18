import assert from "node:assert/strict"
import test from "node:test"
import sharp from "sharp"
import { deriveMedia, MediaLimitError, UnsupportedMediaError } from "./index.ts"

test("inline media distinguishes file and pixel limits from unsupported formats", async () => {
  const png = await sharp({ create: { width: 3, height: 4, channels: 3, background: "red" } }).png().toBuffer()
  const src = "data:image/png;base64," + png.toString("base64")
  await assert.rejects(deriveMedia(src, { maxInputBytes: png.length - 1 }), MediaLimitError)
  await assert.rejects(deriveMedia(src, { maxPixels: 11 }), MediaLimitError)
  const result = await deriveMedia(src, { maxInputBytes: png.length, maxPixels: 12 })
  assert.deepEqual([result.width, result.height, result.mime], [3, 4, "image/webp"])
  await assert.rejects(deriveMedia("data:text/html,%3Cp%3E"), UnsupportedMediaError)
})
