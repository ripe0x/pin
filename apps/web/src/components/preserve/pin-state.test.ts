import assert from "node:assert/strict"
import test from "node:test"
import { filesFor, pinCounts } from "./pin-state"

test("pending and failed requests never count as confirmed pins", () => {
  const statuses = new Map([
    ["a", "pinned"],
    ["b", "queued"],
    ["c", "failed"],
    ["d", "pinning"],
  ] as const)
  assert.deepEqual(pinCounts(["a", "b", "c", "d", "e"], statuses), {
    pinned: 1, queued: 1, failed: 1, pinning: 1, unknown: 1,
  })
})

test("images and animation references are inspected separately", () => {
  const root = "Qma5cfHBshB5MPofo3nUZ3oajeBJ1qLCYB4CRkHoem1geF"
  assert.deepEqual(filesFor({
    metadataCid: root + "/metadata.json",
    metadata: { image: "https://example.com/cover.png", animation_url: "ipfs://" + root + "/work.html" },
  }), [
    { role: "Metadata", cid: root },
    { role: "Image", cid: null },
    { role: "Animation", cid: root },
  ])
})
