import assert from "node:assert/strict"
import test from "node:test"
import { pageMetadata, shareImage, summary } from "./page-metadata"

test("every page has a share image and a canonical URL", () => {
  const page = pageMetadata({ title: "Auctions", description: "Open auctions", path: "/auctions" })
  assert.equal(page.openGraph.images[0].url, "/opengraph-image")
  assert.match(page.alternates.canonical, /^https:\/\/.+\/auctions$/)
})

test("artwork share images are public JPEGs", () => {
  assert.match(shareImage(`https://arweave.net/${"a".repeat(43)}`)!, /^https:\/\/pnd\.fyi\/api\/media\/arweave\/1200\/a{43}$/)
  assert.match(shareImage("data:image/svg+xml,<svg/>", "/api/media/collection/0x1")!, /api%2Fmedia%2Fcollection%2F0x1&/)
  assert.match(shareImage("/api/media/token/0x1/2?bitmap")!, /token%2F0x1%2F2&/)
  assert.equal(shareImage("data:image/svg+xml,<svg/>"), null)
  assert.equal(shareImage(null), null)
})

test("long descriptions are shortened", () => {
  assert.equal(summary("  a\n b ", "x"), "a b")
  assert.equal(summary("", "x"), "x")
  assert.equal(summary("a".repeat(300), "x").length, 200)
})
