// Does the site keep showing art when what it depends on fails?
//
// Runs the production build in a real browser against an ISOLATED, populated
// copy of the index, and breaks the database and the server's upstreams for
// real: dropped connections, connections that stop answering, requests that
// never return. No success is ever faked. Writes to that database.
//
//   DATABASE_URL=postgres://...@127.0.0.1:5432/copy node scripts/check-outages.mjs
//
// From apps/web, after `NETLIFY=true pnpm build`. Set CHROME to a Chrome binary
// if Playwright's own is not installed, and RTT to the round trip to simulate
// between the site and the database (default 100 ms, Ohio to Amsterdam).
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import net from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { chromium } from "@playwright/test"
import postgres from "postgres"

const target = new URL(process.env.DATABASE_URL)
assert.ok(["127.0.0.1", "localhost"].includes(target.hostname), "use an isolated local copy of the index")
const RTT = Number(process.env.RTT ?? 100)
const schema = process.env.INDEXER_SCHEMA ?? "ponder_v5"
const dir = mkdtempSync(join(tmpdir(), "outages-"))
const copies = mkdtempSync(join(tmpdir(), "outages-copies-"))
const upstreams = join(dir, "upstreams")
const setUpstreams = (mode) => writeFileSync(upstreams, mode)
setUpstreams("up")
const db = postgres(process.env.DATABASE_URL, { max: 1 })

// ── a database connection that can be slowed, cut or frozen ────────────────
let database = "up"
let frozen = []
let trips = 0
const sockets = new Set()
const proxy = net.createServer((client) => {
  if (database === "down") return client.destroy()
  const server = net.connect(Number(target.port || 5432), target.hostname)
  sockets.add(client)
  const pass = (from, to, count) => from.on("data", (data) => {
    const send = () => { if (!to.destroyed) to.write(data) }
    if (database === "hang") return void frozen.push(send)
    if (count) trips++
    setTimeout(send, RTT / 2)
  })
  pass(client, server, true)
  pass(server, client, false)
  for (const socket of [client, server]) {
    socket.on("error", () => {})
    socket.on("close", () => { sockets.delete(client); setTimeout(() => { client.destroy(); server.destroy() }, RTT) })
  }
}).listen(0, "127.0.0.1")
await new Promise((resolve) => proxy.once("listening", resolve))
function setDatabase(mode) {
  database = mode
  if (mode === "down") for (const socket of sockets) socket.destroy()
  if (mode === "up") { for (const send of frozen) send(); frozen = [] }
}

// ── the site ────────────────────────────────────────────────────────────────
const port = 4300 + Math.floor(Math.random() * 500)
const origin = `http://127.0.0.1:${port}`
let site
async function start(env = {}) {
  const url = new URL(target)
  url.hostname = "127.0.0.1"
  url.port = String(proxy.address().port)
  site = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port), "-H", "127.0.0.1"], {
    stdio: ["ignore", "ignore", process.env.VERBOSE ? "inherit" : "ignore"],
    env: {
      ...process.env, NETLIFY: "true", DATABASE_URL: url.href, DISPLAY_STORE_DIR: copies, OUTAGE_UPSTREAMS: upstreams,
      NODE_OPTIONS: `--require ${join(process.cwd(), "scripts/outage-upstreams.cjs")}`, ...env,
    },
  })
  for (let i = 0; i < 100; i++) {
    if (await fetch(origin + "/robots.txt").then((r) => r.ok, () => false)) return
    await sleep(100)
  }
  throw new Error("site did not start")
}
async function stop() {
  const gone = new Promise((resolve) => site.once("exit", resolve))
  site.kill("SIGKILL")
  await gone
}
/** What a deploy leaves: no memory, no Next data cache, only the stored copies. */
const coldStart = async (env) => {
  await stop()
  rmSync(".next/cache/fetch-cache", { recursive: true, force: true })
  await start(env)
}

/** Make every stored copy look `ms` old. */
function age(ms) {
  for (const file of readdirSync(copies)) {
    const path = join(copies, file)
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), at: Date.now() - ms }))
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: process.env.HTTPS_PROXY ? [`--proxy-server=${process.env.HTTPS_PROXY}`, "--proxy-bypass-list=127.0.0.1"] : [] })
/** Open a page as a new visitor. `art` is ms until a picture has decoded. */
async function visit(path, { wantArt = true, settle = 0 } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  const began = performance.now()
  const response = await page.goto(origin + path, { waitUntil: "commit" })
  const root = path === "/" ? "#available-now" : /^\/0x/.test(path) ? "section" : "main, body"
  // The shelf is below the fold and its images are lazy: scroll as a visitor would.
  const art = wantArt ? await page.waitForFunction((selector) => {
    if (selector.startsWith("#")) document.querySelector(selector)?.scrollIntoView()
    return [...(document.querySelector(selector)?.querySelectorAll("img, video") ?? [])].some((m) =>
      m.tagName === "VIDEO" ? m.poster || m.readyState > 0 : m.complete && m.naturalWidth > 1 && !m.src.includes("placehold"))
  }, root, { timeout: 20_000, polling: 25 }).then(() => Math.round(performance.now() - began), () => null) : undefined
  if (settle) await page.waitForTimeout(settle)
  await page.waitForFunction(() => document.body)
  const text = await page.evaluate(() => document.body.innerText)
  const title = await page.evaluate(() => document.querySelector("h1")?.innerText ?? "")
  return { status: response.status(), art, text, title, page, close: () => context.close() }
}

const results = []
async function check(name, run) {
  try {
    const note = await run()
    results.push(["ok", name, note ?? ""])
  } catch (error) {
    results.push(["FAIL", name, String(error.message).split("\n")[0]])
  }
  console.log(results.at(-1).join("  "))
}

// ── the works to look at, chosen from the data ─────────────────────────────
// Original art on IPFS, a ready thumbnail, no stored history.
const pick = async (extra) => (await db.unsafe(`
  SELECT m.contract, m.token_id, m.name FROM token_metadata m
  JOIN token_media_delivery d USING (contract, token_id)
  JOIN fnd_shared_mints_seed s ON s.token_id = m.token_id
  WHERE m.contract = '0x3b3ee1931dc30c1957379fac9aba94d1c48a5405' AND NOT m.burned AND m.name <> ''
    AND d.status = 'ready' AND d.thumbnail_url IS NOT NULL AND m.image_url LIKE 'ipfs://%'
    AND NOT EXISTS (SELECT 1 FROM token_transfers t WHERE t.contract = m.contract AND t.token_id = m.token_id)
    ${extra} ORDER BY m.token_id LIMIT 1`))[0]
const work = await pick("")
const other = await pick(`AND m.token_id > '${work.token_id}'`)
const doomed = await pick(`AND m.token_id > '${other.token_id}'`)
const pathOf = (w) => `/${w.contract}/${w.token_id}`
const [artist] = await db.unsafe(`SELECT artist FROM works_directory WHERE preview AND artist LIKE '0x%' AND platform = 'foundation'
  GROUP BY artist HAVING count(*) BETWEEN 30 AND 200 ORDER BY artist LIMIT 1`)
const lists = ["/", "/works", "/artists", "/auctions", "/auctions?view=settled", `/artist/${artist.artist}`]
const [lot] = await db.unsafe(`SELECT a.house, a.auction_id::text, m.name FROM ${schema}.pnd_auctions a
  JOIN token_metadata m ON m.contract = lower(a.token_contract) AND m.token_id = a.token_id::text
  JOIN token_media_delivery d ON d.contract = m.contract AND d.token_id = m.token_id
  WHERE a.status = 'active' AND m.name <> '' AND d.status = 'ready' AND d.thumbnail_url IS NOT NULL ORDER BY a.id LIMIT 1`)
const auctionPath = `/auction/${lot.house}/${lot.auction_id}`
// A price beside its label. A work may be titled "0.03 ETH".
const price = /(Reserve|bid|settlement)[\s·]*[\d.,]+ ETH|[\d.,]+ ETH\s*(Reserve|Current bid|Awaiting)/i
const actions = /Place bid|Settle auction|Start auction/i

try {
  await start()

  await check("first visit to a work: art while history, names and prices hang", async () => {
    setUpstreams("hang")
    const v = await visit(pathOf(work), { settle: 6_000 })
    assert.equal(v.status, 200)
    assert.ok(v.art !== null && v.art < 4_000, `art after ${v.art} ms`)
    assert.equal(v.title, work.name)
    await v.page.click("summary")
    await v.page.waitForFunction(() => /History didn.t load/.test(document.body.innerText), null, { timeout: 25_000 })
    await v.close()
    setUpstreams("up")
    return `art in ${v.art} ms, title "${v.title}", history offers a retry`
  })

  await check("a crowd on one page shares the artwork read", async () => {
    await visit(pathOf(work), { wantArt: false }).then((v) => v.close())
    trips = 0
    await fetch(origin + pathOf(other)).then((r) => r.text())
    const one = trips
    await coldStart()
    age(3 * 86_400_000)
    trips = 0
    const pages = await Promise.all(Array.from({ length: 40 }, () => fetch(origin + pathOf(other)).then((r) => r.text())))
    assert.ok(pages.every((html) => html.includes("<h1")))
    // Each visitor still makes a few small live reads of their own.
    assert.ok(trips < 10 * one, `${trips} trips for 40 visitors, ${one} for one`)
    return `1 visitor: ${one} database trips, 40 at once: ${trips}`
  })

  for (const path of [...lists, auctionPath, pathOf(work), pathOf(doomed)]) await visit(path, { wantArt: false, settle: 1_500 }).then((v) => v.close())

  for (const mode of ["down", "hang"]) {
    await check(`database ${mode}, new instance, copies an hour old: art stays, terms go`, async () => {
      age(3_600_000)
      setDatabase(mode)
      setUpstreams("hang")
      await coldStart()
      const seen = []
      for (const path of [...lists, auctionPath, pathOf(work)]) {
        const v = await visit(path, { settle: path === "/" || /^\/(0x|auction\/)/.test(path) ? 5_500 : 500 })
        assert.equal(v.status, 200, path)
        assert.ok(v.art !== null && v.art < 9_000, `${path}: art after ${v.art} ms`)
        // A settled sale is history, so its price stays.
        if (!path.includes("settled")) assert.doesNotMatch(v.text, price, `${path} shows a price`)
        assert.doesNotMatch(v.text, actions, `${path} offers an action`)
        if (path === "/auctions") assert.match(v.text, /temporarily unavailable/)
        if (/^\/(0x|auction\/)/.test(path)) {
          assert.equal(v.title, path === auctionPath ? lot.name : work.name)
          assert.match(v.text, /Auction status didn.t load/)
        }
        seen.push(`${path.slice(0, 12)} ${v.art}ms`)
        await v.close()
      }
      return seen.join(", ")
    })

    await check(`database ${mode}: a work nobody has opened offers a retry, not a 404 or a blank`, async () => {
      const [unseen] = await db`SELECT contract, token_id FROM works_directory WHERE preview AND platform = ${mode === "down" ? "foundation" : "manifold"} ORDER BY md5(token_id) LIMIT 1`
      const began = performance.now()
      const v = await visit(pathOf(unseen), { wantArt: false })
      const said = await v.page.waitForFunction(() => /Couldn.t load this work/.test(document.body.innerText), null, { timeout: 15_000 }).then(() => true, () => false)
      const took = Math.round(performance.now() - began)
      const text = await v.page.evaluate(() => document.body.innerText)
      await v.close()
      assert.ok(said, `status ${v.status}, page says: ${text.replaceAll("\n", " ").slice(0, 300)}`)
      assert.notEqual(v.status, 404)
      return `after ${took} ms`
    })

    await check(`database back after ${mode}: everything returns without a restart`, async () => {
      setDatabase("up")
      setUpstreams("up")
      await sleep(5_500)
      const until = Date.now() + 20_000
      let ok = false
      while (!ok && Date.now() < until) {
        const [home, auctions, token] = await Promise.all(["/", "/auctions", pathOf(work)].map((p) => visit(p, { wantArt: false, settle: 1_500 })))
        ok = price.test(home.text) && price.test(auctions.text) && !/temporarily unavailable/.test(auctions.text) && !/didn.t load/.test(token.text)
        for (const v of [home, auctions, token]) await v.close()
      }
      assert.ok(ok)
    })
  }

  await check("a burn reaches the page, and an outage does not bring the art back", async () => {
    await db`UPDATE token_metadata SET burned = true WHERE contract = ${doomed.contract} AND token_id = ${doomed.token_id}`
    age(2 * 86_400_000)
    assert.equal((await fetch(origin + pathOf(doomed))).status, 404)
    setDatabase("down")
    await coldStart()
    const html = await fetch(origin + pathOf(doomed))
    assert.equal(html.status, 404)
    setDatabase("up")
  })

  await check("a lot that ends during an outage leaves the shelf", async () => {
    const [lot] = await db.unsafe(`SELECT id, token_contract, token_id::text, end_time::text, first_bid_time::text FROM ${schema}.pnd_auctions
      WHERE status = 'active' AND end_time = 0 ORDER BY id LIMIT 1`)
    await db.unsafe(`UPDATE ${schema}.pnd_auctions SET first_bid_time = 1, end_time = extract(epoch FROM now())::bigint + 12 WHERE id = $1`, [lot.id])
    const href = `/${lot.token_contract}/${lot.token_id}"`
    try {
      age(3_600_000)
      await sleep(5_500)
      assert.ok((await fetch(origin).then((r) => r.text())).includes(href), "an ending lot leads the shelf")
      setDatabase("down")
      await sleep(12_000)
      assert.ok(!(await fetch(origin).then((r) => r.text())).includes(href), "still listed after it ended")
    } finally {
      setDatabase("up")
      await db.unsafe(`UPDATE ${schema}.pnd_auctions SET first_bid_time = $2::numeric, end_time = $3::numeric WHERE id = $1`, [lot.id, lot.first_bid_time, lot.end_time])
    }
  })

  await check("link previews: last good answer during an outage, and no bad card is cached", async () => {
    const record = `/share/record${pathOf(work)}`
    assert.match(await fetch(origin + record).then((r) => r.text()), new RegExp(` by `))
    setDatabase("down")
    await coldStart()
    const again = await fetch(origin + record)
    assert.equal(again.status, 200)
    const card = await fetch(`${origin}/share/artist/0x${"12".repeat(20)}`)
    assert.equal(card.headers.get("netlify-cdn-cache-control"), "no-store")
    setDatabase("up")
  })

  await check("copies unavailable: pages work from the database, and fail honestly without it", async () => {
    await coldStart({ DISPLAY_STORE_DIR: "/dev/null/none" })
    const v = await visit(pathOf(work))
    assert.equal(v.title, work.name)
    assert.ok(v.art !== null)
    await v.close()
    setDatabase("down")
    const broken = await visit(pathOf(work), { wantArt: false, settle: 1_500 })
    assert.match(broken.text, /Couldn.t load this work/)
    await broken.close()
    const home = await visit("/", { wantArt: false })
    const began = performance.now()
    await home.page.waitForFunction(() => /Auctions didn.t load/.test(document.body.innerText), null, { timeout: 12_000 })
    await home.close()
    setDatabase("up")
    return `the home shelf says so after ${Math.round(performance.now() - began)} ms`
  })
} finally {
  await db`UPDATE token_metadata SET burned = false WHERE contract = ${doomed.contract} AND token_id = ${doomed.token_id}`
  await browser.close()
  await stop()
  proxy.close()
  for (const socket of sockets) socket.destroy()
  await db.end()
}
const failed = results.filter(([state]) => state === "FAIL").length
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
