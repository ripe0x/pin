import assert from "node:assert/strict"
import { test } from "node:test"
import postgres from "postgres"
import { artistSorts, parseBrowse, platforms, workSorts, type Directory, type Params } from "./browse"
import { browseStatement, directoryStatement, type BrowseRow } from "./browse-query"

// Opt in with a populated index whose directories the worker has just filled:
// TEST_BROWSE_DB=1 node --conditions=react-server --import tsx --test src/lib/directory-parity.test.ts
test("the stored directories return exactly what the live queries would", {
  skip: process.env.TEST_BROWSE_DB !== "1",
}, async () => {
  const sql = postgres(process.env.DATABASE_URL!, {
    prepare: false, max: 1, connection: { default_transaction_read_only: true, jit: "off" },
  })
  const cases: [Directory, Params][] = []
  for (const [platform] of platforms) {
    for (const [sort] of workSorts) for (const page of ["1", "2", "40"]) cases.push(["works", { platform, sort, page }])
    for (const [sort] of artistSorts) for (const page of ["1", "2"]) cases.push(["artists", { platform, sort, page }])
  }
  for (const q of ["punk", "50%", "_", "#12", "0x3b3ee193", ".eth", "no such work anywhere"]) {
    cases.push(["works", { q }], ["works", { q, sort: "title" }], ["artists", { q }])
  }
  let compared = 0
  try {
    await sql.begin("isolation level repeatable read read only", async (tx) => {
      const read = async ({ text, values }: { text: string; values: (string | number)[] }) =>
        (await tx.unsafe<BrowseRow[]>(text, values)).map((r) => [
          r.contract, r.token_id, r.artist, r.display_name, r.platform, r.title, r.total,
          r.image_url, r.animation_url, r.seller ?? null, r.price ?? null, r.has_bid ?? null,
        ])
      for (const [kind, params] of cases) {
        const query = parseBrowse(kind, params)
        const live = await read(browseStatement(kind, query))
        assert.deepEqual(await read(directoryStatement(kind, query)), live, `${kind} ${JSON.stringify(params)}`)
        compared += live.length
      }
    })
    assert.ok(compared > 1_000, `only ${compared} rows compared`)
  } finally {
    await sql.end()
  }
})
