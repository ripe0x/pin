import { test } from "node:test"
import assert from "node:assert/strict"
import { parseThumbnailRequests, thumbnailBatchSize } from "./thumbnail-demand"
import { chooseDisplayMedia } from "./display-media"

const contract = "0x6fe9193276bf7abcbee44ab7afd717d637d6faf0"
const key = contract + ":2503"

test("only canonical token keys, bounded before deduplication, reach the queue", () => {
  const ids = Array.from({ length: thumbnailBatchSize }, (_, i) => contract + ":" + i)
  assert.equal(parseThumbnailRequests(ids)?.length, thumbnailBatchSize)
  assert.deepEqual(parseThumbnailRequests([key, key]), [{ contract, tokenId: "2503" }])
  for (const data of [null, {}, key, [], [null], [key, {}], [...ids, key], [contract + ":01"],
    [key + "?foo"], ["https://pnd.fyi"], [contract + ":" + "1".repeat(79)]]) {
    assert.equal(parseThumbnailRequests(data), null)
  }
})

test("only explicit first-delivery candidates forward a thumbnail request alongside visible media", () => {
  const ref = { contract, tokenId: "2503" }
  const metadata = { imageUrl: "ipfs://artwork", animationUrl: null }
  assert.equal(chooseDisplayMedia(metadata, null, ref).thumbnailKey, key)
  assert.equal(chooseDisplayMedia(metadata, undefined, ref).thumbnailKey, undefined)
  assert.equal(chooseDisplayMedia(null, null, ref).thumbnailKey, undefined)
})
