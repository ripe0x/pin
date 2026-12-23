import assert from "node:assert/strict"
import test from "node:test"
import { decodeInlineMedia } from "./inline-media"

test("decodes allowed base64 image data", () => {
  const decoded = decodeInlineMedia("data:image/png;base64,aGVsbG8=")

  assert.equal(decoded?.contentType, "image/png")
  assert.equal(Buffer.from(decoded?.body ?? []).toString("utf8"), "hello")
})

test("decodes percent encoded image data", () => {
  const decoded = decodeInlineMedia("data:image/svg+xml,%3Csvg%3E%3C%2Fsvg%3E")

  assert.equal(decoded?.contentType, "image/svg+xml")
  assert.equal(Buffer.from(decoded?.body ?? []).toString("utf8"), "<svg></svg>")
})

test("rejects unsupported, malformed, empty, and oversized data", () => {
  assert.equal(decodeInlineMedia("data:text/html;base64,aGVsbG8="), null)
  assert.equal(decodeInlineMedia("not-a-data-uri"), null)
  assert.equal(decodeInlineMedia("data:image/png;base64,"), null)
  assert.equal(
    decodeInlineMedia(`data:image/png;base64,${"a".repeat(7 * 1024 * 1024)}`),
    null,
  )
})

test("accepts extra data URI parameters and stray percent signs", () => {
  const svg = '<svg width="100%"><text>é</text></svg>'
  for (const prefix of ["data:image/svg+xml;utf8,", "data:image/svg+xml;charset=utf-8,"]) {
    assert.equal(Buffer.from(decodeInlineMedia(prefix + svg)?.body ?? []).toString("utf8"), svg)
  }
  const encoded = decodeInlineMedia("data:image/svg+xml;charset=utf-8;base64," + Buffer.from(svg).toString("base64"))
  assert.equal(Buffer.from(encoded?.body ?? []).toString("utf8"), svg)
})
