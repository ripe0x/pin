// Runs findCandidates' real SQL against a real Postgres with every
// db/migrations file applied. Skipped unless TEST_DATABASE_URL is set,
// because CI has no database:
//   TEST_DATABASE_URL=postgres://... node --experimental-strip-types --test src/tasks/derive-token-media.test.ts
import { strict as assert } from "node:assert"
import { randomBytes } from "node:crypto"
import { test } from "node:test"

const url = process.env.TEST_DATABASE_URL

test("derive-token-media only picks requested tokens", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url
  const { sql } = await import("../db.ts")
  const { findCandidates, isFixedMediaSource } = await import("./derive-token-media.ts")

  assert.equal(isFixedMediaSource("https://pnd.fyi/cover.png"), false)
  assert.equal(isFixedMediaSource("ipns://example.org/cover.png"), false)
  assert.equal(isFixedMediaSource("ipfs://bafybeif5k77d4xvr34kvcbkt4xk4w6gw7h2tpyrzs5hhpmfs2rlk5d2ksq"), true)
  assert.equal(isFixedMediaSource("data:image/svg+xml,<svg/>"), true)
  const C = "0x00000000000000000000000000000000000000aa"
  const meta = (id: string, image: string, burned = false) => sql`
    INSERT INTO token_metadata (contract, token_id, image_url, burned)
    VALUES (${C}, ${id}, ${image}, ${burned})
    ON CONFLICT (contract, token_id) DO UPDATE SET image_url = EXCLUDED.image_url, burned = EXCLUDED.burned
  `
  const request = (id: string) =>
    sql`INSERT INTO token_media_requests (contract, token_id) VALUES (${C}, ${id}) ON CONFLICT DO NOTHING`

  await sql`DELETE FROM token_media_requests WHERE contract = ${C}`
  await sql`DELETE FROM token_media_delivery WHERE contract = ${C}`
  await meta("1", "ipfs://bafy-never-viewed/1.png")
  await meta("2", "ipfs://bafy-viewed/2.png")
  await meta("3", "ipfs://bafy-viewed-burned/3.png", true)
  await meta("4", "ipfs://bafy-already-ready/4.png")
  await request("2")
  await request("3")
  await request("4")
  await sql`
    INSERT INTO token_media_delivery (contract, token_id, source_url, status, thumbnail_url)
    VALUES (${C}, '4', 'ipfs://bafy-already-ready/4.png', 'ready', 'https://cdn.example/4.webp')
  `
  t.after(async () => {
    await sql`DELETE FROM token_media_requests WHERE contract = ${C}`
    await sql`DELETE FROM token_media_delivery WHERE contract = ${C}`
    await sql`DELETE FROM token_metadata WHERE contract = ${C}`
    await sql.end()
  })

  const mine = (await findCandidates()).filter((c) => c.contract === C)
  assert.deepEqual(mine, [{ contract: C, tokenId: "2", sourceUrl: "ipfs://bafy-viewed/2.png" }])

  // A source change on a requested, already-derived token re-derives it.
  await meta("4", "ipfs://bafy-new-art/4.png")
  const rederive = (await findCandidates()).filter((c) => c.contract === C).map((c) => c.tokenId).sort()
  assert.deepEqual(rederive, ["2", "4"])

  // A due retry beats newer requests. A null retry time means that the
  // source hit a resource limit or exhausted all attempts.
  for (const id of ["6", "7", "8", "9"]) {
    await meta(id, "ipfs://queued/" + id)
    await request(id)
  }
  await sql`
    INSERT INTO token_media_delivery (contract, token_id, source_url, status, attempt_count, next_attempt_at)
    VALUES
      (${C}, '6', 'ipfs://queued/6', 'failed', 1, NOW() - INTERVAL '1 day'),
      (${C}, '7', 'ipfs://queued/7', 'failed', 1, NULL),
      (${C}, '8', 'ipfs://queued/8', 'failed', 1, NOW() + INTERVAL '1 day'),
      (${C}, '9', 'ipfs://queued/9', 'failed', 10, NOW() - INTERVAL '1 day')
  `
  const queued = async () => (await findCandidates()).filter((c) => c.contract === C).map((c) => c.tokenId)
  assert.deepEqual(await queued(), ["6", "2", "4"])
  await meta("7", "ipfs://smaller/7")
  assert.deepEqual(await queued(), ["6", "2", "4", "7"])

  // A large inline source (real tokens carry 100 KB+ data: URIs) must be
  // storable: a btree on source_url rejected it and stalled the queue.
  // Random bytes: Postgres compresses index entries, so a repetitive
  // string would fit and hide the bug.
  const inline = `data:image/png;base64,${randomBytes(110_000).toString("base64")}`
  await meta("5", inline)
  await request("5")
  await sql`
    INSERT INTO token_media_delivery (contract, token_id, source_url, status)
    VALUES (${C}, '5', ${inline}, 'pending')
  `
  const reuse = await sql`SELECT count(*)::int AS n FROM token_media_delivery WHERE source_url = ${inline}`
  assert.equal(reuse[0].n, 1)
})

