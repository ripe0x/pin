import { test } from "node:test"
import { strict as assert } from "node:assert"
import { payoutAtDay, calculate, conflictsWithDraft, connectDraft, landingIdea, readIdea, draftKey, emptyDraft, eth, readDraft, stepNumber } from "./tbd-draft.ts"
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

test("drafts separate artists and ignore legacy artwork selections", () => {
  assert.equal(draftKey("0xAa"), draftKey("0xaa"))
  assert.notEqual(draftKey("0xAa"), draftKey("0xbb"))
  const saved = readDraft(JSON.stringify({ fields: { title: "Test", artist: "Other" }, works: [{ title: "Old" }] }))
  assert.deepEqual(saved, { fields: { ...emptyDraft, title: "Test" } })
  assert.deepEqual(readDraft(JSON.stringify(saved)), saved)
  assert.deepEqual(readDraft(null), { fields: emptyDraft })
})

test("connecting to an empty wallet keeps the form, including the chosen layout and unfinished inputs", () => {
  const guest = { fields: { ...emptyDraft, title: "Intervals", price: "0.", minimum: "", mountSeed: "42" } }
  for (const mountSeed of ["", "17"]) {
    const result = connectDraft({ fields: { ...emptyDraft, mountSeed } }, guest)
    assert.equal(result.draft, guest)
    assert.equal(result.choice, null)
  }
  const layoutOnly = { fields: { ...emptyDraft, mountSeed: "54" } }
  assert.equal(connectDraft(readDraft(null), layoutOnly).draft, layoutOnly)
})

test("opening an untouched guest form, reconnecting, or switching wallets resumes the saved project", () => {
  const saved = { fields: { ...emptyDraft, title: "Intervals", description: "Keep", mountSeed: "7" } }
  for (const guest of [null, { fields: { ...emptyDraft, mountSeed: "3" } }, readDraft(JSON.stringify(saved))]) {
    assert.deepEqual(connectDraft(saved, guest), { draft: saved, choice: null })
  }
})

test("different wallet and guest projects require a choice even if they edited different fields", () => {
  const saved = { fields: { ...emptyDraft, title: "Intervals", description: "Keep", mountSeed: "7" } }
  const guest = { fields: { ...emptyDraft, description: "A photograph", minimum: "40", mountSeed: "5" } }
  const { draft, choice } = connectDraft(saved, guest)
  assert.equal(draft, saved)
  assert.equal(choice, guest)
  assert.equal(draft.fields.minimum, "25")
  assert.equal(choice.fields.description, "A photograph")
})

test("card escapes artist text and varies with token number", () => {
  const first = tokenPreview("<b>", "A & B", "1")
  assert.match(first, /&lt;b&gt;/)
  assert.match(first, /A &amp; B/)
  assert.match(first, /#1/)
  assert.notEqual(first, tokenPreview("<b>", "A & B", "2"))
})

test("keyboard steps stay inside sale and payout limits", () => {
  assert.equal(stepNumber(emptyDraft, "minimum", 1), "26")
  assert.equal(stepNumber(emptyDraft, "duration", -1), "6")
  assert.equal(stepNumber({ ...emptyDraft, stream: "1" }, "stream", -1), "1")
  assert.equal(stepNumber(emptyDraft, "limit", 1), "25")
  assert.equal(stepNumber({ ...emptyDraft, limit: "25" }, "limit", -1), "")
  assert.equal(stepNumber(emptyDraft, "wallet", 1), "1")
  assert.equal(stepNumber(emptyDraft, "reserve", -1), "0")
  assert.equal(stepNumber({ ...emptyDraft, advance: "96" }, "advance", 1), "96.99")
  assert.equal(stepNumber({ ...emptyDraft, royalty: "50" }, "royalty", 1), "50")
})

test("ETH steps preserve wei and respect the early price", () => {
  assert.equal(stepNumber(emptyDraft, "price", -1), "0.03")
  assert.equal(stepNumber(emptyDraft, "floor", -1), "0.04")
  assert.equal(stepNumber({ ...emptyDraft, price: "0.001000000000000001" }, "price", 1), "0.002000000000000001")
})

test("an untouched calculator resumes the draft and a new estimate keeps both numbers", () => {
  assert.equal(landingIdea(emptyDraft), null)
  const patch = landingIdea({ ...emptyDraft, minimum: "50" })!
  assert.deepEqual(patch, { minimum: "50", price: "0.04" })
  assert.equal(conflictsWithDraft({ ...emptyDraft, price: "1" }, patch), true)
  assert.equal(conflictsWithDraft({ ...emptyDraft, title: "Saved title" }, patch), false)
  assert.equal(conflictsWithDraft({ ...emptyDraft, title: "Saved title" }, { ...emptyDraft, title: "Guest" }), true)
  assert.notEqual(draftKey("guest"), draftKey("0xAa"))
})

test("the mount seed persists independently of the edition number and calculator", () => {
  for (const mountSeed of ["0", "32", "4294967295"]) {
    const d = readDraft(JSON.stringify({ fields: { mountSeed } }))
    assert.equal(d.fields.mountSeed, mountSeed)
    assert.equal(landingIdea(d.fields), null)
    assert.deepEqual(calculate(d.fields), calculate(emptyDraft))
  }
  for (const mountSeed of [null, "4294967296", "-1", "1.2", "1e7", "NaN"]) {
    assert.equal(readDraft(JSON.stringify({ fields: { mountSeed } })).fields.mountSeed, "")
  }
})

test("legacy descriptions keep their paragraph order and survive a second save", () => {
  const original = { work: "  A photograph ", purpose: "Travel", notes: "One\ntwo", mountSeed: "42" }
  const draft = readDraft(JSON.stringify({ fields: original }))
  assert.equal(draft.fields.description, "A photograph\n\nTravel\n\nOne\ntwo")
  assert.equal(draft.fields.mountSeed, "42")
  assert.deepEqual(readDraft(JSON.stringify(draft)), draft)
  assert.equal(readDraft(JSON.stringify({ fields: { ...original, description: "" } })).fields.description, "")
})

test("landing fragments become one editable description without tying prose to sale terms", () => {
  const idea = { work: "a clock", purpose: "draw every minute.", minimum: "40", price: "0.1" }
  const expected = { description: "I want to make a clock. With your support, I could draw every minute.", minimum: "40", price: "0.1" }
  assert.deepEqual(landingIdea(idea), expected)
  assert.deepEqual(readIdea(JSON.stringify(idea)), expected)
  assert.deepEqual(readIdea(JSON.stringify(expected)), expected)
  assert.equal(conflictsWithDraft({ ...emptyDraft, description: "Do not lose" }, expected), true)
  assert.equal(landingIdea({ ...idea, work: "" })?.description, "With your support, I could draw every minute.")
  assert.equal(landingIdea({ ...idea, purpose: "" })?.description, "I want to make a clock.")
})

test("the timeline tracks the artist and one early copy against the same balance", () => {
  for (const [day, paid, refund] of [[0, "0.4", "0.0228"], [30, "0.59", "0.0152"],
    [60, "0.78", "0.0076"], [90, "0.97", "0"]] as const) {
    const p = payoutAtDay(emptyDraft, day)
    assert.equal(eth(p.artist), paid + " ETH")
    assert.equal(eth(p.refund), refund + " ETH")
    assert.equal(p.artist + p.remaining + p.fees, p.total)
  }
  const tiny = payoutAtDay({ ...emptyDraft, minimum: "3", price: "0.000000000000000007" }, 45)
  assert.equal(tiny.refund, 3n)
  assert.equal(tiny.artist, 12n)
})
