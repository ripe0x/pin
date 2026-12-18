import assert from "node:assert/strict"
import { test } from "node:test"
import { galleryDocument } from "./gallery-export-program.ts"

test("gallery embeds only inline HTML, with restrictions before the work", () => {
  const html = "<!doctype html><html><head><title>Étude</title></head><body><canvas></canvas></body></html>"
  const doc = galleryDocument("data:text/html;base64," + Buffer.from(html).toString("base64"))
  assert.ok(doc)
  assert.equal(doc, galleryDocument("data:text/html;charset=utf-8," + encodeURIComponent(html)))
  assert.ok(doc.indexOf("Content-Security-Policy") < doc.indexOf("<title>"))
  assert.match(doc, /default-src 'none'/)
  assert.match(doc, /<title>Étude<\/title>/)
  assert.equal(galleryDocument("https://pnd.fyi"), null)
  assert.equal(galleryDocument("data:text/plain,Hello"), null)
  assert.equal(galleryDocument("data:text/html;base64,????"), null)
})
