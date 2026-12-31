import { test } from "node:test"
import assert from "node:assert/strict"
import { fileSource, sourceGroup, sourcesFor, uniqueWorks } from "./work-sources"

test("group recorded locations without treating gateways as copies or exposing query strings", () => {
  assert.equal(fileSource("https://example.org/ipfs/abc?q=1"), "example.org")
  assert.equal(fileSource("ipfs://abc"), "IPFS")
  assert.equal(fileSource("ar://abc"), "Arweave")
  assert.equal(fileSource("data:image/svg+xml,"), "Inline")
  assert.equal(fileSource("bad uri"), "Unknown")
})

test("group locations by whether an artist may need to act", () => {
  assert.deepEqual(["Inline", "IPFS", "Arweave", "art.example", "Unknown"].map(sourceGroup),
    ["Onchain", "IPFS or Arweave", "IPFS or Arweave", "Other server", "Not found"])
})

test("separate a playable asset from its still and leave missing data unknown", () => {
  assert.deepEqual(sourcesFor({metadata: null, image: "ipfs://a", animation: "https://art.example/work"}), [
    { label: "Metadata", source: "Unknown" },
    { label: "Image", source: "IPFS" },
    { label: "Animation", source: "art.example" },
  ])
  assert.deepEqual(sourcesFor({metadata: "ar://a", image: null, animation: "data:text/html,"}).map(f => f.source), ["Arweave", "Inline"])
})

test("overlapping sources for the same contract and ID share one slot", () => {
  const items = [{contract: "0xAb", tokenId: "1"}, {contract: "0xab", tokenId: "1"}, {contract: "0xab", tokenId: "2"}, {contract: "0xcd", tokenId: "1"}]
  assert.deepEqual(uniqueWorks(items), [items[0], items[2], items[3]])
})
