import assert from "node:assert/strict"
import { test } from "node:test"
import { cardWorks } from "./artist-card-works"

const shape = {
  contract: "0x6fe9193276bf7abcbee44ab7afd717d637d6faf0",
  tokenId: "2503",
  url: "https://pnd.fyi/cdn/media-cache/v1/be/be45254797299d6a977b3e28cebea80e5cf80f7b07273827fcd09c77dc115cf5.webp",
}
const zorb = {
  contract: "0x3351d7243688dc71c5e3548e839d2a8d58fe10a4",
  tokenId: "267",
  url: "https://pnd.fyi/cdn/media-cache/v1/26/26a1eabc19ac555c84ae0a64771d1f998ccb0079cbff9d2414a5289bb62a8ac1.webp",
}

test("preserve ranked thumbnail order and ignore duplicate and non-derivative URLs", () => {
  assert.deepEqual(cardWorks([zorb, zorb, { ...shape, url: "https://pnd.fyi/" }, shape]), {
    covers: [zorb.url, shape.url], missing: [],
  })
  assert.deepEqual(cardWorks([]), { covers: [], missing: [] })
})

test("reserve slots for missing thumbnails and bound queued work together with rendered work", () => {
  const missing = ["2502", "2501", "2500", "2499"].map(tokenId => ({ contract: shape.contract, tokenId, url: null }))
  assert.deepEqual(cardWorks([shape, shape, ...missing, zorb]), {
    covers: [shape.url], missing: missing.slice(0, 3),
  })
})
