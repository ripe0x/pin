import { strict as assert } from "node:assert"
import { test } from "node:test"
import { hasCacheablePreview } from "./cacheable-preview"

test("long-lived previews require both a usable title and an image", () => {
  const image = "ipfs://art"
  const animationOnly = { name: "Art", animation_url: "ipfs://video" }
  assert.equal(hasCacheablePreview("1", animationOnly), false)
  assert.equal(hasCacheablePreview("1", null), false)
  for (const name of [null, "", "  ", "#1", " Token #1 "]) {
    assert.equal(hasCacheablePreview("1", { name, image }), false)
  }
  assert.equal(hasCacheablePreview("1", { name: "Art", image: " " }), false)
  assert.equal(hasCacheablePreview("1", { name: "Art", image }), true)
})
