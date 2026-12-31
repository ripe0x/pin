import assert from "node:assert/strict"
import { test } from "node:test"
import { ARWEAVE_GATEWAYS } from "@pin/shared"
import { chooseDisplayMedia } from "./display-media.ts"
import { inlineMediaUrl } from "./inline-media-url.ts"
import { optimizeImageUrl } from "./optimize-image-url.ts"

const resized = (src: string) => new URL(optimizeImageUrl(src, 200)).searchParams.get("url")

test("every Arweave gateway shares one PND copy, and the metadata CDN is resized", () => {
  const id = "a".repeat(43)
  for (const gateway of ARWEAVE_GATEWAYS) {
    assert.equal(optimizeImageUrl(`${gateway}/${id}/1.png`, 800), `/api/media/arweave/800/${id}/1.png`)
  }
  for (const [asked, served] of [[96, 200], [600, 800], [1000, 1600], [1200, 1600], [2400, 1600]]) {
    assert.equal(optimizeImageUrl(`https://arweave.net/${id}`, asked), `/api/media/arweave/${served}/${id}`)
  }
  assert.equal(resized("https://nft-cdn.alchemy.com/eth-mainnet/abc"), "nft-cdn.alchemy.com/eth-mainnet/abc")
})

test("inline bitmaps are resized but inline SVGs keep their original bytes", () => {
  const ref = { contract: "0xabc", tokenId: "1" }
  const src = (imageUrl: string) => {
    const media = chooseDisplayMedia({ imageUrl, animationUrl: null }, null, ref)
    assert.equal(media.kind, "image")
    return (media as { src: string }).src
  }
  assert.equal(resized(src("data:image/gif;base64,AAAA")), "pnd.fyi/api/media/token/0xabc/1")
  for (const svg of ["data:image/svg+xml;base64,AAAA", "data:image/SVG+xml,<svg/>"]) {
    assert.equal(src(svg), "/api/media/token/0xabc/1")
    assert.equal(optimizeImageUrl(src(svg)), src(svg))
  }
  assert.equal(inlineMediaUrl("0xabc", "1", "https://x.test/a.png"), "/api/media/token/0xabc/1")
})

test("other sources pass through unchanged", () => {
  for (const src of ["/works/a.webp", "https://pnd.fyi/cdn/media-cache/a.webp", "data:image/png;base64,AAAA", "https://unknown.example/a.png", "https://arweave.net/a.mp4"]) {
    assert.equal(optimizeImageUrl(src), src)
  }
})
