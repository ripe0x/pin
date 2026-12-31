// Runs the real statements against a real Postgres with every db/migrations
// file applied. Skipped unless TEST_DATABASE_URL is set:
//   TEST_DATABASE_URL=postgres://... node --experimental-strip-types --test src/tasks/token-metadata-store.test.ts
import { strict as assert } from "node:assert"
import { test } from "node:test"
import type { MetadataOutcome } from "@pin/token-metadata/store"

const url = process.env.TEST_DATABASE_URL

test("metadata writes keep good answers whatever order they finish in", { skip: !url }, async (t) => {
  process.env.DATABASE_URL = url
  const { sql } = await import("../db.ts")
  const { claimMissingMetadata, dueMetadataSql, metadataOutcome, recordIndexedMetadata, recordMetadata } =
    await import("@pin/token-metadata/store")
  const contract = "0x00000000000000000000000000000000000000ab"
  const clear = () => sql`DELETE FROM token_metadata WHERE contract = ${contract}`
  await clear()
  t.after(async () => { await clear(); await sql.end() })

  const ref = (tokenId: string) => ({ contract, tokenId })
  const row = async (id: string) => (await sql`SELECT * FROM token_metadata WHERE contract = ${contract} AND token_id = ${id}`)[0]
  const due = async (id: string) => (await sql.unsafe(
    `SELECT 1 FROM token_metadata m WHERE contract = $1 AND token_id = $2 AND ${dueMetadataSql}`, [contract, id])).length === 1
  const content = (name: string, image?: string): MetadataOutcome => ({ kind: "content", metadata: { name, image } })
  const nothing: MetadataOutcome = { kind: "nothing", reason: "gateway timed out" }
  const at = (seconds: number) => ({ startedAt: new Date(Date.now() + seconds * 1000) })

  await t.test("a failure finishing after a success leaves the artwork alone", async () => {
    await recordMetadata(sql, ref("1"), content("Art", "ipfs://a"), at(-5))
    for (const scheduled of [true, false]) await recordMetadata(sql, ref("1"), nothing, { ...at(-10), scheduled })
    const r = await row("1")
    assert.deepEqual([r.name, r.image_url, r.burned, r.last_error], ["Art", "ipfs://a", false, "gateway timed out"])
    assert.equal(await due("1"), false, "content is not retried")
  })

  await t.test("an older read never replaces a newer one, in either direction", async () => {
    assert.equal(await recordMetadata(sql, ref("2"), content("New", "ipfs://new"), at(-1)), true)
    assert.equal(await recordMetadata(sql, ref("2"), content("Old", "ipfs://old"), at(-60)), false)
    assert.equal(await recordMetadata(sql, ref("2"), { kind: "burned" }, at(-60)), false)
    assert.deepEqual([(await row("2")).name, (await row("2")).burned], ["New", false])
  })

  await t.test("many writers racing end on the newest answer", async () => {
    const writes = Array.from({ length: 20 }, (_, i) => recordMetadata(sql, ref("3"), content(`v${i}`), at(i - 30)))
    writes.push(...Array.from({ length: 10 }, () => recordMetadata(sql, ref("3"), nothing, at(0))))
    await Promise.all(writes.sort(() => Math.random() - 0.5))
    assert.equal((await row("3")).name, "v19")
  })

  await t.test("a withdrawn image goes, a burn hides the token, a reorg brings it back", async () => {
    await recordMetadata(sql, ref("4"), content("Art", "ipfs://a"), at(-9))
    await recordMetadata(sql, ref("4"), content("Art"), at(-8))
    assert.equal((await row("4")).image_url, null)
    await recordMetadata(sql, ref("4"), { kind: "burned" }, at(-7))
    assert.deepEqual([(await row("4")).name, (await row("4")).burned], ["Art", true])
    await recordMetadata(sql, ref("4"), content("Art", "ipfs://a"), at(-6))
    assert.deepEqual([(await row("4")).image_url, (await row("4")).burned], ["ipfs://a", false])
  })

  await t.test("the worker backs off, and visits neither delay nor speed it up", async () => {
    let previous = 0
    for (let i = 1; i <= 12; i++) {
      await recordMetadata(sql, ref("5"), nothing, { ...at(0), scheduled: true })
      const r = await row("5")
      const wait = r.next_attempt_at.getTime() - r.fetched_at.getTime()
      assert.equal(r.fetch_attempts, i)
      assert.ok(wait <= 7 * 86_400_000 * 1.21 && (i === 1 || i > 10 || wait > previous * 1.5), `${i}: ${wait}`)
      previous = wait
    }
    const before = await row("5")
    await sql`UPDATE token_metadata SET fetched_at = now() - interval '1 hour' WHERE contract = ${contract} AND token_id = '5'`
    assert.equal(await claimMissingMetadata(sql, ref("5")), true, "a visit may look")
    await recordMetadata(sql, ref("5"), nothing, at(0))
    const after = await row("5")
    assert.deepEqual([after.next_attempt_at, after.fetch_attempts], [before.next_attempt_at, before.fetch_attempts])
  })

  await t.test("a crowd opening one unknown token gets one lookup, and a dead one releases it", async () => {
    const claims = await Promise.all(Array.from({ length: 25 }, () => claimMissingMetadata(sql, ref("6"))))
    assert.equal(claims.filter(Boolean).length, 1)
    assert.equal(await claimMissingMetadata(sql, ref("6")), false)
    await sql`UPDATE token_metadata SET fetched_at = now() - interval '2 minutes' WHERE contract = ${contract} AND token_id = '6'`
    assert.equal(await claimMissingMetadata(sql, ref("6")), true)
    await recordMetadata(sql, ref("6"), content("Found"), at(0))
    assert.equal(await claimMissingMetadata(sql, ref("6")), false, "content is never claimed")
  })

  await t.test("rows from before the migration follow the same schedule", async () => {
    await sql`INSERT INTO token_metadata (contract, token_id, fetched_at, fetch_attempts) VALUES
      (${contract}, '7', now() - interval '6 minutes', 0), (${contract}, '8', now() - interval '6 minutes', 3)`
    assert.deepEqual([await due("7"), await due("8")], [true, false])
  })

  await t.test("a platform index fills gaps, proves nothing by omission, and skips no-op writes", async () => {
    await recordMetadata(sql, ref("9"), content("Art", "ipfs://a"), at(-5))
    const before = await row("9")
    await recordIndexedMetadata(sql, ref("9"), { name: null, image: "", description: undefined })
    assert.deepEqual(await row("9"), before)
    await recordIndexedMetadata(sql, ref("9"), { description: "Words" })
    const r = await row("9")
    assert.deepEqual([r.name, r.image_url, r.description], ["Art", "ipfs://a", "Words"])
  })

  await t.test("only proof counts as an answer", () => {
    assert.equal(metadataOutcome({ metadata: null, exists: null }).kind, "nothing")
    assert.equal(metadataOutcome({ metadata: null, exists: true }).kind, "nothing")
    assert.equal(metadataOutcome({ metadata: { name: " " }, exists: true }).kind, "nothing")
    assert.equal(metadataOutcome({ metadata: null, exists: false }).kind, "burned")
    assert.equal(metadataOutcome({ metadata: { animation_url: "ipfs://v" }, exists: true }).kind, "content")
  })
})
