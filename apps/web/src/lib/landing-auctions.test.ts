import { strict as assert } from "node:assert"
import { test } from "node:test"
import postgres from "postgres"
import { preview } from "./discovery"
import { chooseDisplayMedia } from "./display-media"

// Run against a populated index with TEST_AUCTIONS_DB=1 and node --conditions=react-server --import tsx --test.
test("the open auction read supplies titles and artwork without a thumbnail lookup", {
  skip: process.env.TEST_AUCTIONS_DB !== "1",
}, async () => {
  assert.ok(process.env.DATABASE_URL)
  const db = postgres(process.env.DATABASE_URL, {
    max: 1, prepare: false, connection: { default_transaction_read_only: true, statement_timeout: 4000 },
  })
  globalThis.__pndPgClient = db
  try {
    const { getActivePndAuctions } = await import("./indexer-queries")
    const auctions = await getActivePndAuctions(36)
    assert.ok(auctions?.length)
    const rows = await db`
      SELECT contract, token_id, name, image_url, animation_url
      FROM token_metadata
      WHERE NOT burned AND (contract, token_id) IN (
        SELECT * FROM unnest(${auctions.map(a => a.tokenContract.toLowerCase())}::text[],
                             ${auctions.map(a => a.tokenId)}::text[])
      )
    `
    let previews = 0
    for (const a of auctions) {
      const ref = { contract: a.tokenContract.toLowerCase(), tokenId: a.tokenId }
      const stored = rows.find(r => r.contract === ref.contract && r.token_id === ref.tokenId)
      assert.equal(a.metadata.name, stored?.name ?? null)
      assert.equal(a.metadata.imageUrl, stored?.image_url ?? null)
      assert.equal(a.metadata.animationUrl, stored?.animation_url ?? null)
      if (stored?.name && /^(https?|ipfs):\/\//i.test(stored.image_url)) {
        assert.ok(preview(chooseDisplayMedia(a.metadata, undefined, ref)).image)
        previews++
      }
    }
    assert.ok(previews > 0, "expected at least one titled auction with remote artwork")
  } finally {
    await db.end()
    delete globalThis.__pndPgClient
  }
})
