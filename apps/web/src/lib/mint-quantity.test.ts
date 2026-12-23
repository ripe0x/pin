import assert from "node:assert/strict"
import test from "node:test"
import { mintQuantity } from "./mint-quantity"

test("a quantity must be a whole number from 1 to what is left", () => {
  for (const amount of [0, -1, 1.5, NaN]) {
    const result = mintQuantity(amount, 5n, 10n)
    assert.equal(result.valid, false, String(amount))
    assert.equal(result.total, null)
    assert.match(result.message ?? "", /whole number/)
  }
  assert.deepEqual(mintQuantity(5, 5n, 10n), { valid: true, total: 50n, message: null })
  assert.deepEqual(mintQuantity(6, 5n, 10n), { valid: false, total: null, message: "Only 5 left." })
})

test("an open edition has no upper limit", () => {
  assert.equal(mintQuantity(1000, null, 0n).total, 0n)
})
