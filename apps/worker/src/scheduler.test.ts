import assert from "node:assert/strict"
import { test } from "node:test"

process.env.DATABASE_URL ??= "postgres://127.0.0.1:1/unused"
process.env.ALCHEMY_MAINNET_URL ??= "http://127.0.0.1:1"

test("tasks sharing an interval never start together", async (t) => {
  const { startOffsets } = await import("./scheduler.ts")
  const { sql } = await import("./db.ts")
  t.after(() => sql.end())
  const offsets = startOffsets(19)
  assert.equal(offsets[0], 0)
  assert.ok(offsets.at(-1)! < 5 * 60_000)
  for (const [i, a] of offsets.entries()) {
    for (const b of offsets.slice(0, i)) assert.ok(Math.abs(a - b) >= 15_000)
  }
})
