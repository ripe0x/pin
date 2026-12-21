import { test } from "node:test"
import assert from "node:assert/strict"
import { httpsLink, profileWebsite } from "./artist-page"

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

test("ENS websites accept domains or HTTPS links and reject unsafe records", () => {
  assert.equal(profileWebsite("  artist.example/works  "), "https://artist.example/works")
  assert.equal(profileWebsite("https://artist.example"), "https://artist.example/")
  for (const record of [null, "", "javascript:alert(1)", "//bad.example", "https://a@b.example", "bad.example@other.example", "not a site"])
    assert.equal(profileWebsite(record), "")
})
