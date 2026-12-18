import { test } from "node:test"
import assert from "node:assert/strict"
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts"
import {
  applySelection,
  draftJSON,
  emptyPage,
  fromToken,
  httpsLink,
  parseSelection,
  readDraft,
  selected,
  selectionFor,
} from "./artist-page"
import { pageMessage, verifyChange } from "./artist-page-signature"

const contract = "0x5f7a68f0549464dd524ab5670f6d83c26f2d48a0"
const work = fromToken({
  contract,
  tokenId: "79",
  title: "Departure",
  imageUrl: "ar://CGwVQYqBEt3lI1j_X2Xy_8_pnh2h81kiiyNi1WX1pQ4",
  auction: null,
})
const two = { ...work, id: contract + ":94", title: "the burden of existence", text: "Second" }
const hidden = { ...work, id: contract + ":95", text: "Unpublished", visible: false }
const base = { ...emptyPage(contract, "Artist"), items: [work, two, hidden] }

test("signed presentation preserves order, excludes hidden work and ignores client-supplied artwork and sales data", () => {
  const selection = selectionFor({ ...base, items: [two, hidden, work] })
  assert.deepEqual(selection.items, [
    { id: two.id, text: two.text },
    { id: work.id, text: "" },
  ])
  assert.equal(JSON.stringify(selection).includes("Unpublished"), false)
  const parsed = parseSelection({
    ...selection,
    items: selection.items.map((w) => ({ ...w, url: "https://example.com", title: "changed" })),
  })
  assert.deepEqual(selected(applySelection(base, parsed)), [two, work])
  assert.throws(() => parseSelection({ ...selection, items: [selection.items[0], selection.items[0]] }))
  assert.throws(() => parseSelection({ ...selection, items: [{ id: "file-1", text: "" }] }))
  assert.throws(() => parseSelection({ ...selection, statement: "x".repeat(651) }))
})
test("draft restores hidden notes, keeps indexed data current and identifies missing works", () => {
  const draft = draftJSON(base)
  const refreshed = { ...base, items: [{ ...work, title: "Updated" }, two, hidden] }
  assert.deepEqual(readDraft(draft, refreshed), refreshed)
  assert.throws(() => readDraft(draft, { ...base, items: [two] }))
  assert.throws(() => readDraft(draft, emptyPage()))
  assert.throws(() => readDraft('{"version":2}', base))
})
test("links require HTTPS without credentials", () => {
  for (const input of [
    "",
    "http://example.com",
    "https://",
    "https://abc@example.com",
    "//example.com",
    "https://foo bar",
  ])
    assert.equal(httpsLink(input), "")
  assert.equal(httpsLink("https://example.org"), "https://example.org/")
})
test("publication binds artist, content, operation, revision, site and expiry to a real signature", async () => {
  const signer = privateKeyToAccount(generatePrivateKey())
  const address = signer.address.toLowerCase() as typeof signer.address
  const origin = "https://pnd.fyi",
    now = Math.floor(Date.now() / 1000)
  const change = { address, selection: selectionFor(base), revision: 0, expires: now + 120 }
  const signed = {
    ...change,
    signature: await signer.signMessage({ message: pageMessage(change, origin) }),
  }
  assert.deepEqual(await verifyChange(signed, address, origin, now), change)
  assert.equal(await verifyChange(signed, address, origin, now + 130), null)
  assert.equal(await verifyChange(signed, address, "https://example.org", now), null)
  assert.equal(await verifyChange(signed, contract, origin, now), null)
  for (const edits of [
    { selection: null },
    { revision: 1 },
    { selection: { ...signed.selection, sales: false } },
    { selection: { ...signed.selection, url: "https://example.com" } },
  ]) {
    assert.equal(await verifyChange({ ...signed, ...edits }, address, origin, now), null)
  }
})
