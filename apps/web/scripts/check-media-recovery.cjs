// Run from apps/web after next build, with DATABASE_URL and INDEXER_SCHEMA set:
// node --conditions=react-server --import tsx scripts/check-media-recovery.cjs
// Use real indexed works, real Next caches, and a read-only connection. Only
// failures are injected, before the driver sends the affected query.
require("next/dist/server/node-environment-baseline")
const assert = require("node:assert/strict")
const { test } = require("node:test")
const { IncrementalCache } = require("next/dist/server/lib/incremental-cache")
const { NextRequest } = require("next/server")
const postgres = require("postgres")

assert.ok(process.env.DATABASE_URL && process.env.INDEXER_SCHEMA)
globalThis.__incrementalCache = new IncrementalCache({
  fs: require("node:fs/promises"), dev: false, flushToDisk: false,
  serverDistDir: require("node:os").tmpdir(), requestHeaders: {},
  maxMemoryCacheSize: 8_000_000,
  getPrerenderManifest: () => require("../.next/prerender-manifest.json"),
})

let fail
let failed = 0
let reads = 0
const db = globalThis.__pndPgClient = postgres(process.env.DATABASE_URL, {
  prepare: false, max: 1, connection: { default_transaction_read_only: true, statement_timeout: 4000 },
  debug(_, query) {
    reads++
    if (fail?.test(query)) {
      failed++
      throw new Error("Interrupted secondary read")
    }
  },
})
const { browse } = require("../src/lib/browse-data.ts")
const { parseBrowse } = require("../src/lib/browse.ts")
const { getCachedEnrichedPage } = require("../src/lib/artist-cache.ts")
const { getAuctionShelf, getOpenAuctions } = require("../src/lib/landing-auctions.ts")
const { getRecentSettledAuctions } = require("../src/lib/indexer-queries.ts")
const { chooseDisplayMedia } = require("../src/lib/display-media.ts")
const { GET: image } = require("../src/app/api/media/[...source]/route.ts")
const { GET: program } = require("../src/app/api/artwork-program/[contract]/[tokenId]/route.ts")
const { GET: metadata } = require("../src/app/api/meta/[contract]/[tokenId]/route.ts")

test("artwork recovery on a populated index", async t => {
  t.after(() => db.end())
  assert.equal((await db`SHOW transaction_read_only`)[0].transaction_read_only, "on")
  for (const kind of ["works", "artists"]) {
    await t.test(kind + " keeps original previews when media batches fail", async () => {
      const query = parseBrowse(kind, {})
      const before = failed
      fail = /unnest[\s\S]*token_metadata|token_metadata[\s\S]*unnest|token_media_delivery/i
      const result = await browse(kind, query)
      fail = undefined
      assert.ok(failed > before && !result.unavailable && result.works.length)
      const count = reads
      const cached = await browse(kind, query)
      assert.equal(reads, count)
      assert.deepEqual(cached.works.map(w => w.image), result.works.map(w => w.image))
      const refs = cached.works.map(w => w.href.split("/").slice(-2))
      const expected = await db`
        SELECT contract, token_id FROM token_metadata
        WHERE (contract, token_id) IN (SELECT * FROM unnest(
          ${refs.map(r => r[0])}::text[], ${refs.map(r => r[1])}::text[]))
          AND NOT burned AND image_url ~* '^(https?|ipfs|ar|data:image/)' `
      assert.ok(expected.length)
      for (const r of expected) {
        const item = cached.works.find(w => w.href.endsWith("/" + r.contract + "/" + r.token_id))
        assert.ok(item?.image)
      }
    })
  }

  await t.test("open and settled lots retain original artwork", async () => {
    fail = /token_media_delivery|FROM token_metadata\s+WHERE/i
    const { cards: shelf } = await getAuctionShelf()
    const { cards: open } = await getOpenAuctions()
    const settled = await getRecentSettledAuctions()
    fail = undefined
    for (const cards of [shelf, open]) {
      assert.ok(cards.length && cards.some(c => c.title && c.artwork.kind !== "none"))
      const originals = await db`SELECT contract, token_id FROM token_metadata
        WHERE NOT burned AND image_url ~ '^(https?|ipfs):' AND (contract, token_id) IN (SELECT * FROM unnest(
          ${cards.map(c => c.tokenContract.toLowerCase())}::text[], ${cards.map(c => c.tokenId)}::text[]))`
      for (const r of originals) {
        const card = cards.find(c => c.tokenContract.toLowerCase() === r.contract && c.tokenId === r.token_id)
        assert.notEqual(card.artwork.kind, "none")
      }
    }
    assert.ok(settled?.length)
    const previews = settled.filter(r => r.title && /^(https?|ipfs):/.test(r.imageUrl))
    assert.ok(previews.length)
    for (const r of previews) {
      assert.notEqual(chooseDisplayMedia(r, undefined, { contract: r.tokenContract, tokenId: r.tokenId }).kind, "none")
    }
    t.diagnostic(`${shelf.length} shelf, ${open.length} open, ${settled.length} settled`)
  })

  await t.test("a partial artist page is rendered once and retried", async () => {
    const rows = await db`
      SELECT w.contract, w.token_id AS "tokenId", w.artist AS creator, w.platform, NULL AS "collectionName"
      FROM works_directory w LEFT JOIN token_metadata m USING (contract, token_id)
      WHERE w.artist LIKE '0x%' AND NOT w.preview AND m.contract IS NULL LIMIT 1`
    assert.ok(rows.length)
    // Fail the follow-up before the resolver can fall through to RPC.
    fail = /FROM token_metadata\s+WHERE contract/i
    const before = failed
    for (let i = 0; i < 2; i++) {
      const page = await getCachedEnrichedPage([...rows])
      assert.equal(page.length, 1)
      assert.equal(page[0].metadata, null)
    }
    fail = undefined
    assert.equal(failed - before, 2)
  })

  await t.test("media routes distinguish unavailable from missing and recover immediately", async () => {
    const [img] = await db`SELECT contract, token_id FROM token_metadata WHERE NOT burned
      AND image_url LIKE 'data:image/%' AND octet_length(image_url) < 250000 LIMIT 1`
    const [html] = await db`SELECT contract, token_id FROM token_metadata WHERE NOT burned
      AND animation_url LIKE 'data:text/html%' AND octet_length(animation_url) < 16000000 LIMIT 1`
    const [art] = await db`SELECT contract, token_id FROM token_metadata WHERE NOT burned
      AND name <> '' AND image_url LIKE 'ipfs://%' LIMIT 1`
    const req = new NextRequest("http://localhost/", { headers: { "user-agent": "Mozilla/5.0" } })
    const params = row => ({ params: Promise.resolve({ contract: row.contract, tokenId: row.token_id }) })
    const getImage = row => image(req, { params: Promise.resolve({ source: ["token", row.contract, row.token_id] }) })
    for (const read of [() => getImage(img), () => program(req, params(html)), () => metadata(req, params(art))]) {
      assert.equal((await read()).status, 200)
      fail = /FROM token_metadata/i
      const error = await read()
      fail = undefined
      assert.equal(error.status, 503)
      assert.equal(error.headers.get("cache-control"), "no-store")
      assert.equal((await read()).status, 200)
    }
    assert.equal((await getImage(art)).status, 404)
    assert.match((await metadata(req, params(art))).headers.get("cache-control"), /max-age=31536000/)
    const [empty] = await db`SELECT contract, token_id FROM token_metadata
      WHERE NOT burned AND name IS NULL AND image_url IS NULL AND description IS NULL AND animation_url IS NULL
        AND fetched_at > now() - interval '35 seconds' LIMIT 1`
    if (empty) {
      const res = await metadata(req, params(empty))
      assert.equal(res.status, 503)
      assert.equal(res.headers.get("cache-control"), "no-store")
    } else t.diagnostic("No empty token in the resolver cooldown window")
  })
})
