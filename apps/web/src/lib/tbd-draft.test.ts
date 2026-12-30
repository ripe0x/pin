import { test } from "node:test"
import { strict as assert } from "node:assert"
import { calculate, draftKey, emptyDraft, eth, readDraft, toggleWork, type Work } from "./tbd-draft.ts"
import { tokenPreview } from "../components/tbd/token-preview.js"

test("the default early minimum pays an advance, stream and fee per token", () => {
  const { total, count, fee, advance, locked, errors } = calculate(emptyDraft)
  assert.deepEqual(errors, {})
  assert.equal(eth(total), "1 ETH")
  assert.equal(eth(count * advance), "0.4 ETH")
  assert.equal(eth(count * fee), "0.03 ETH")
  assert.equal(eth(count * locked), "0.57 ETH")
})

test("round per token, keep the minimum independent of the later reserve", () => {
  const d = { ...emptyDraft, price: ".000000000000000039", limit: "25", reserve: "75" }
  const t = calculate(d)
  assert.equal(t.advance, 15n)
  assert.equal(t.fee, 1n)
  assert.equal(t.locked, 23n)
  assert.equal(t.total, 975n)
  assert.equal(t.total, calculate({ ...d, limit: "", reserve: "" }).total)
  assert.equal(t.floor, t.unit)
})

test("invalid early and public terms cannot be previewed", () => {
  for (const [key, value] of Object.entries({
    minimum: "1.5", price: "0", duration: "36501", advance: "97", stream: "0",
    limit: "24", floor: "0.039999999999999999", reserve: "-1", wallet: "0.5", royalty: "50.01",
  })) {
    assert.ok(key in calculate({ ...emptyDraft, [key]: value }).errors, key)
  }
  assert.deepEqual(calculate({ ...emptyDraft, royalty: "50", advance: "96.99", limit: "25" }).errors, {})
})

test("drafts separate artists and restore only known fields and unique works", () => {
  assert.equal(draftKey("0xAa"), draftKey("0xaa"))
  assert.notEqual(draftKey("0xAa"), draftKey("0xbb"))
  const works: Work[] = Array.from({ length: 5 }, (_, i) => ({
    contract: "0x" + "a".repeat(40), tokenId: String(i), title: "Test", imageUrl: "", surface: false,
  }))
  const saved = readDraft(JSON.stringify({ fields: { title: "Test", artist: "Other" }, works: [works[0], ...works] }))
  assert.deepEqual(saved.fields, { ...emptyDraft, title: "Test" })
  assert.equal(saved.works.length, 4)
  assert.equal(toggleWork(saved.works, works[4]).length, 4)
  assert.equal(toggleWork(saved.works, works[0]).length, 3)
  assert.deepEqual(readDraft(null).works, [])
})

test("card escapes artist text and varies with token number", () => {
  const first = tokenPreview("<b>", "A & B", "1")
  assert.match(first, /&lt;b&gt;/)
  assert.match(first, /A &amp; B/)
  assert.match(first, /#1/)
  assert.notEqual(first, tokenPreview("<b>", "A & B", "2"))
})
