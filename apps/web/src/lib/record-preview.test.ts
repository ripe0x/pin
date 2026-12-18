import { test } from "node:test"
import assert from "node:assert/strict"
import reads, { config } from "../../../../netlify/edge-functions/public-page-reads.js"
import training, { config as deny } from "../../../../netlify/edge-functions/training-crawlers.js"
import { artistMetadata } from "./artist-metadata"
import { previewDocument } from "./record-preview"

test("crawler routes are isolated from browser navigation and RSC requests", () => {
  const id = "0x" + "Ab".repeat(20)
  const path = new RegExp(config.pattern)
  assert.equal(config.header.rsc, false)
  assert.deepEqual(config.method, ["GET", "HEAD"])
  for (const p of ["/artist/" + id, "/catalog/" + id, "/" + id + "/20"]) {
    assert.match(p, path)
    const request = (ua: string) => new Request("https://pnd.fyi" + p + "/?tracking=1", { headers: { "user-agent": ua } })
    for (const ua of ["Claude-User", "ChatGPT-User", "Googlebot", "Slackbot-LinkExpanding", "Discordbot", "Twitterbot"]) {
      assert.equal(reads(request(ua))?.href, "https://pnd.fyi/share/record" + p.toLowerCase())
    }
    for (const ua of ["Mozilla/5.0", "Mozilla/5.0 Telegram", "Mozilla/5.0 Discord", "Claude-Agent"]) {
      assert.equal(reads(request(ua)), undefined)
    }
  }
  for (const p of ["/studio/" + id, "/auction/" + id + "/20", "/share/artist/" + id, "/api/media/request"]) {
    assert.doesNotMatch(p, path)
  }
})

test("training policy leaves search, user fetchers, and robots.txt available", () => {
  const ua = new RegExp(deny.header["user-agent"])
  assert.equal(deny.excludedPath, "/robots.txt")
  for (const bot of ["ClaudeBot/1.0", "Mozilla/5.0 (compatible; GPTBot/1.3)"]) assert.match(bot, ua)
  for (const bot of ["Claude-SearchBot", "Claude-User", "ChatGPT-User", "OAI-SearchBot"]) assert.doesNotMatch(bot, ua)
  assert.equal(training().status, 403)
})

test("stored previews preserve artist card revisions and escape all public fields", async () => {
  const { openGraph } = artistMetadata({ id: "0xabc", name: '"><script>', description: "A & B", revision: 7 })
  const response = previewDocument(openGraph, true)
  const body = await response.text()
  assert.doesNotMatch(body, /<script|__next/i)
  assert.match(body, /&quot;&gt;&lt;script&gt;/)
  assert.match(body, /A &amp; B/)
  assert.match(body, /noindex, nofollow/)
  assert.match(body, /og:image:width" content="1200"/)
  assert.match(body, /twitter:image".*\/share\/artist\/0xabc\?v=grid-7/)
  assert.match(response.headers.get("Netlify-CDN-Cache-Control")!, /max-age=300/)
})
