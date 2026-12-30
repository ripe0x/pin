// Run against local PostgreSQL after migrations 005, 006 and 010.
// PGHOST=/path/to/socket node --conditions=react-server --import tsx scripts/check-cache-writes.cjs
// Only session-local tables are writable through the test search path.
require("next/dist/server/node-environment-baseline")
const assert = require("node:assert/strict")
const { test } = require("node:test")
const { AfterRunner } = require("next/dist/server/after/run-with-after")
const { AfterContext } = require("next/dist/server/after/after-context")
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external")
const postgres = require("postgres")

test("cache writes finish inside the lookup and failures leave the result usable", async t => {
  assert.ok(process.env.PGHOST?.startsWith("/"), "use a local PostgreSQL socket")
  process.env.NETLIFY = "true"
  const db = globalThis.__pndPgClient = postgres({
    host: process.env.PGHOST, database: process.env.PGDATABASE || "postgres",
    max: 1, prepare: false, connection: { search_path: "pg_temp", statement_timeout: 2000 },
  })
  t.after(() => db.end())
  const { pgCache, writeCacheEntry } = require("../src/lib/pg-cache.ts")
  const { writeContractIdentity } = require("../src/lib/contract-identity-store.ts")
  const { writeEnsIdentity } = require("../src/lib/ens-identity-store.ts")
  await db`CREATE TEMP TABLE cache_entries (LIKE public.cache_entries INCLUDING ALL)`
  await db`CREATE TEMP TABLE contract_identity (LIKE public.contract_identity INCLUDING ALL)`
  await db`CREATE TEMP TABLE ens_identities (LIKE public.ens_identities INCLUDING ALL)`

  const runner = new AfterRunner()
  const read = async () => (await db`SELECT current_database() AS name`)[0].name
  const name = await read()
  await workAsyncStorage.run({ afterContext: new AfterContext(runner.context) }, async () => {
    const request = pgCache("db", 60, read)
    assert.equal(runner.awaiter.awaiter.promises.size, 1)
    assert.equal(await request, name)
    // A follow-up SELECT on this connection would queue behind even an
    // abandoned INSERT. Check the request lifetime before issuing any SQL.
    // Let Next dispose of settled promises without polling the socket.
    await Promise.resolve()
    await Promise.resolve()
    assert.equal(runner.awaiter.awaiter.promises.size, 0)
    assert.equal(await pgCache("db", 60, () => assert.fail("cache miss")), name)
    await writeCacheEntry("db", null, 30)
    assert.equal(await pgCache("db", 30, () => assert.fail("null miss")), null)
    await writeCacheEntry("db", { name }, -1)
    assert.equal(await pgCache("db", 30, read), name)
    await writeContractIdentity(name, { name, symbol: null, hasBytecode: false, isERC721: false, isERC1155: false })
    await writeEnsIdentity(name, { ensName: null, avatarUrl: null })
    // Force a real write failure by restricting the allowed cache keys.
    await db`ALTER TABLE cache_entries ADD CHECK (key <> 'denied')`
    assert.equal(await pgCache("denied", 30, read), name)
  })
  await runner.executeAfter()
  const [result] = await db`SELECT
    (SELECT count(*)::int FROM cache_entries) AS entries,
    (SELECT count(*)::int FROM contract_identity) AS contracts,
    (SELECT count(*)::int FROM ens_identities) AS identities`
  assert.deepEqual({ ...result }, { entries: 1, contracts: 1, identities: 1 })
})
