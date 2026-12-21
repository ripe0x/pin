import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import postgres from "postgres"
import { createPublicClient, custom, erc721Abi, http, parseEventLogs, zeroAddress } from "viem"
import { mainnet } from "viem/chains"

// Opt in with TEST_MINT_SCANS=1. Only temporary tables on local Postgres.
// The two receipts cover a collector mint and an artist mint to self.
test("completed mint scans leave the queue even when every mint was a purchase", {
  skip: process.env.TEST_MINT_SCANS !== "1",
}, async () => {
  const rpc = "https://mainnet.gateway.tenderly.co"
  const local = "postgres://localhost/postgres"
  process.env.DATABASE_URL = local
  process.env.ALCHEMY_MAINNET_URL = rpc
  const { indexReceivedMints, pendingMintScans } = await import("./manifold.ts")
  const sql = postgres(local, { max: 1, prepare: false, connection: { search_path: "pg_temp" } })
  const client = createPublicClient({ chain: mainnet, transport: http(rpc) })
  const head = 26_679_451n

  async function receiptMint(hash: `0x${string}`, tokenId: bigint) {
    const receipt = await client.getTransactionReceipt({ hash })
    assert.equal(receipt.status, "success")
    assert.ok(receipt.blockNumber <= head)
    const log = parseEventLogs({ abi: erc721Abi, logs: receipt.logs, eventName: "Transfer" })
      .find(l => l.args.from === zeroAddress && l.args.tokenId === tokenId)
    assert.ok(log)
    return {
      artist: log.args.to.toLowerCase() as `0x${string}`,
      received: [{ contract: log.address.toLowerCase(), tokenId: String(tokenId), blockNum: receipt.blockNumber }],
    }
  }

  try {
    assert.equal(await client.getChainId(), 1)
    const buyer = await receiptMint("0x12f9045cc67d7f185649212210cf84e4dbc804fd661031ecd11ce44225bc2750", 17n)
    const creator = await receiptMint("0x8c1b6b8f8516c12b747e3e118bcbb68b2c5c0eed6734c133c6669e970bf89c4c", 49n)
    for (const migration of ["001_artist_tokens", "007_worker_cursors"]) {
      const source = await readFile(new URL(`../../../../db/migrations/${migration}.sql`, import.meta.url), "utf8")
      await sql.unsafe(source.replace("CREATE TABLE IF NOT EXISTS", "CREATE TEMP TABLE"))
    }
    await sql`CREATE TEMP TABLE known_artists (address text PRIMARY KEY)`
    await sql`INSERT INTO known_artists VALUES (${buyer.artist}), (${creator.artist})`
    const first = await pendingMintScans(sql, "", 1)
    assert.equal(first.length, 1)
    const next = await pendingMintScans(sql, first[0].address, 1)
    assert.equal(next.length, 1)
    assert.notEqual(first[0].address, next[0].address)
    assert.equal((await pendingMintScans(sql, next[0].address, 1))[0].address, first[0].address)

    const failed = createPublicClient({
      chain: mainnet,
      transport: custom({ request: async () => { throw new Error("RPC unavailable") } }, { retryCount: 0 }),
    })
    assert.equal(await indexReceivedMints({ sql, client: failed, head, ...buyer }), null)
    assert.equal((await pendingMintScans(sql, "", 5)).length, 2)

    const result = await indexReceivedMints({ sql, client, head, ...buyer })
    assert.equal(result?.rowsWritten, 0)
    assert.equal((await sql`SELECT * FROM artist_tokens`).length, 0)
    assert.deepEqual((await pendingMintScans(sql, "", 5)).map(r => r.address), [creator.artist])
    const [cursor] = await sql`SELECT * FROM worker_cursors WHERE task = 'scan-manifold'`
    assert.equal(cursor.scope, buyer.artist + ":mints-to")
    assert.equal(BigInt(cursor.last_block), head)

    assert.equal((await indexReceivedMints({ sql, client, head, ...creator }))?.rowsWritten, 1)
    assert.equal((await sql`SELECT artist FROM artist_tokens`)[0].artist, creator.artist)
    assert.equal((await pendingMintScans(sql, "", 5)).length, 0)
    await indexReceivedMints({ sql, client, head: head + 1n, artist: buyer.artist, received: [] })
    const [updated] = await sql`SELECT last_block FROM worker_cursors WHERE scope = ${cursor.scope}`
    assert.equal(BigInt(updated.last_block), head + 1n)
  } finally {
    await sql.end()
  }
})
