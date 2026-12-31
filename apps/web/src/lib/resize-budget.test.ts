import test from "node:test"
import assert from "node:assert/strict"
import { decodedPixels } from "./resize-budget.ts"

test("a huge JPEG costs its reduced size", () => {
  const header = { format: "jpeg", width: 15660, height: 21000 }
  assert.equal(decodedPixels(header, 800), 1958 * 2625)
  assert.equal(decodedPixels(header, 4000), 7830 * 10500)
})

test("other formats and small outputs decode in full", () => {
  assert.equal(decodedPixels({ format: "png", width: 15660, height: 21000 }, 200), 15660 * 21000)
  assert.equal(decodedPixels({ format: "jpeg", width: 1000, height: 1000 }, 800), 1_000_000)
})

test("a rotated JPEG shrinks by its displayed width", () => {
  const header = { format: "jpeg", width: 21000, height: 1600, orientation: 6 }
  assert.equal(decodedPixels(header, 1600), 21000 * 1600)
})

test("a header without dimensions is refused", () => {
  assert.equal(decodedPixels({ format: "jpeg" }, 800), null)
})
