import { test } from "node:test"
import assert from "node:assert/strict"
import reads, { config } from "../../../../netlify/edge-functions/public-page-reads.js"
import training, { config as deny } from "../../../../netlify/edge-functions/block-training-crawlers.js"
import { artistMetadata } from "./artist-metadata"
import { previewDocument } from "./record-preview"

test("crawler routes are isolated from browser navigation and RSC requests", () => {
  const id = "0x" + "Ab".repeat(20)
  const path = new RegExp(config.pattern)
  assert.equal(config.header.rsc, false)
  assert.equal(config.method, "GET")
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
  assert.equal("method" in deny, false)
  const request = (method: string, agent = "ClaudeBot/1.0") =>
    new Request("https://pnd.fyi/works", { method, headers: { "user-agent": agent } })
  assert.equal(training(request("GET"))?.status, 403)
  assert.equal(training(request("HEAD"))?.status, 403)
  assert.equal(training(request("POST")), undefined)
  assert.equal(training(request("GET", "GPTBot/1.3"))?.status, 403)
  for (const agent of ["Twitterbot", "Slackbot-LinkExpanding", "OAI-SearchBot", "Claude-User"]) {
    const original = new Request("https://pnd.fyi/artist/0x" + "a".repeat(40), {
      headers: { "user-agent": agent },
    })
    const target = reads(original)
    assert.ok(target)
    assert.equal(training(new Request(target, original)), undefined)
  }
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

test("stored previews respect V5 burns and trades before metadata catches up", {
  skip: process.env.TEST_BROWSE_DB !== "1",
}, async () => {
  const { default: postgres } = await import("postgres")
  const { storedArtworkSql } = await import("./record-preview-query")
  assert.ok(process.env.DATABASE_URL)
  const sql = postgres(process.env.DATABASE_URL, {
    prepare: false, max: 1, connection: { default_transaction_read_only: true, statement_timeout: 4000 },
  })
  try {
    const read = (contract: string, id: string) => sql.unsafe(storedArtworkSql, [contract, id])
    const burned = await read("0x3b3ee1931dc30c1957379fac9aba94d1c48a5405", "35330")
    assert.equal(burned.length, 0)
    const traded = await read("0xb31e4d2ac1ce351dd0bf3492ec4c6b65c717d2bd", "5")
    assert.equal(traded.length, 1)
    if (!traded[0].known) assert.equal(traded[0].creator, null)
    const unknown = await read("0x0000000000000000000000000000000000000000", "0")
    assert.equal(unknown.length, 0)
  } finally {
    await sql.end()
  }
})
