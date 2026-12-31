// Run with PGHOST pointing to a local socket after migration 010:
// node --conditions=react-server --import tsx scripts/check-surface-cache.cjs
const assert = require("node:assert/strict")
const { test } = require("node:test")
const postgres = require("postgres")

test("Surface reads round-trip through PostgreSQL without losing bigint precision", async t => {
  assert.ok(process.env.PGHOST?.startsWith("/"), "use a local PostgreSQL socket")
  process.env.INDEXER_DISABLED = "1"
  process.env.MAINNET_RPC_URL = "https://mainnet.gateway.tenderly.co"
  const db = globalThis.__pndPgClient = postgres({
    host: process.env.PGHOST, database: "postgres", prepare: false, max: 1,
    connection: { search_path: "pg_temp" },
  })
  t.after(() => db.end())
  await db`CREATE TEMP TABLE cache_entries (LIKE public.cache_entries INCLUDING ALL)`
  const { cachedSurfaceRead } = require("../src/lib/surface-cache.ts")
  const { getCollection, getCollectionToken, getClient } = require("../src/lib/collection-onchain.ts")
  const { getMainnetRpcUrls } = require("../src/lib/alchemy-rpc.ts")
  assert.deepEqual(getMainnetRpcUrls(), [process.env.MAINNET_RPC_URL])
  assert.equal(await getClient().getChainId(), 1)

  const address = "0xd938ff57d2c7111880a4ea5c8e6a92796c72a76e"
  const collection = await getCollection(address, "display")
  const token = await getCollectionToken(address, 2259n)
  assert.equal(collection?.name, "Homage to the Punk")
  assert.equal(typeof collection.cfg.supplyCap, "bigint")
  assert.equal(typeof collection.minted, "bigint")
  assert.equal(token?.tokenId, 2259n)
  assert.ok(token.image)
  const rows = await db`SELECT key, updated_at FROM cache_entries
    WHERE (key LIKE 'sc-collection-%' OR key LIKE 'sc-token:%') AND expires_at > now() ORDER BY key`
  assert.equal(rows.length, 2)
  assert.deepEqual(await getCollection(address, "display"), collection)
  assert.deepEqual(await getCollectionToken(address, 2259n), token)
  const hits = await db`SELECT key, updated_at FROM cache_entries WHERE key = ANY(${rows.map(r => r.key)}::text[]) ORDER BY key`
  assert.deepEqual([...hits], [...rows])

  // Exercise a number above JS integer precision and a decimal string side by side.
  const read = async () => {
    const [{ value }] = await db`SELECT (10::numeric^18 + 1)::numeric(78,0)::text AS value`
    return [{ amount: BigInt(value), label: value }]
  }
  const partial = await cachedSurfaceRead("large", 30, read, () => false)
  assert.equal(partial[0].amount, 1000000000000000001n)
  assert.equal((await db`SELECT count(*)::int AS n FROM cache_entries WHERE key LIKE 'large:%'`)[0].n, 0)
  const stored = await cachedSurfaceRead("large", 30, read)
  assert.equal(stored[0].amount, 1000000000000000001n)
  assert.equal(stored[0].label, "1000000000000000001")
  assert.deepEqual(await cachedSurfaceRead("large", 30, () => assert.fail("miss")), stored)
  const absent = async () => (await db`SELECT value FROM cache_entries WHERE false`)[0]?.value ?? null
  assert.equal(await cachedSurfaceRead("retry", 30, absent), null)
  assert.deepEqual(await cachedSurfaceRead("retry", 30, read), stored)
})
