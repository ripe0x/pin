// From apps/web after a Netlify-mode production build, with DATABASE_URL and
// INDEXER_SCHEMA for a populated index: node scripts/check-cold-start.cjs
const assert = require("node:assert/strict")
const { once } = require("node:events")
const { createServer } = require("node:http")
const { resolve } = require("node:path")
const { test } = require("node:test")

test("a cold homepage loads the auction shelf without initializing unrelated routes", async t => {
  process.env.NODE_ENV = "production"
  process.env.NETLIFY = "true"
  const url = new URL(process.env.DATABASE_URL)
  url.searchParams.set("default_transaction_read_only", "on")
  process.env.DATABASE_URL = url.href

  const app = require("next")({ dev: false, hostname: "127.0.0.1" })
  await app.prepare()
  const server = createServer(app.getRequestHandler())
  t.after(async () => {
    server.close()
    await app.close()
    await globalThis.__pndPgClient?.end()
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const origin = "http://127.0.0.1:" + server.address().port
  const response = await fetch(origin)
  assert.equal(response.status, 200)
  const html = await response.text()
  const db = globalThis.__pndPgClient
  assert.equal((await db`SHOW transaction_read_only`)[0].transaction_read_only, "on")
  assert.match(html, /id="available-now"/, "open auction section missing")

  // Check the actual modules loaded by Next, independent of machine speed.
  const paths = require("../.next/server/app-paths-manifest.json")
  const loaded = route => Boolean(require.cache[resolve(".next/server", paths[route])])
  assert.ok(loaded("/page"))
  assert.ok(!loaded("/works/page"), "Works was preloaded by the homepage")
  assert.ok(!loaded("/api/activity/route"), "activity API was preloaded by the homepage")

  const works = await fetch(origin + "/works")
  assert.equal(works.status, 200)
  assert.ok(!(await works.text()).includes("Couldn’t load works"))
  assert.ok(loaded("/works/page"), "Works did not load on demand")
})
