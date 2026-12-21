import { strict as assert } from "node:assert"
import { test } from "node:test"
import postgres from "postgres"
import { browseHref, pageSize, parseBrowse, type Directory, type Params } from "./browse.ts"
import { browseStatement, type BrowseRow } from "./browse-query.ts"

test("pagination preserves searches, filters and ordering but drops retired view controls", () => {
  for (const kind of ["works", "artists"] as const) {
    assert.equal(browseHref(kind, parseBrowse(kind, {})), "/" + kind)
    const query = parseBrowse(kind, {
      q: "  A & B + 50%_#1  ", platform: "foundation", page: "17", view: "index",
      sort: kind === "works" ? "oldest" : "recent",
    })
    assert.equal(query.q, "A & B + 50%_#1")
    const href = new URL(browseHref(kind, query), "https://pnd.fyi")
    assert.equal(href.searchParams.has("view"), false)
    assert.deepEqual(parseBrowse(kind, Object.fromEntries(href.searchParams)), query)
    const { text, values } = browseStatement(kind, query)
    assert.equal(text.includes(query.q), false)
    assert.doesNotMatch(text, /\bartist_pages\b/i)
    assert.deepEqual(values.slice(0, 4), ["foundation", query.q, pageSize, 16 * pageSize])
  }
})

test("invalid or repeated controls cannot select an arbitrary order or offset", () => {
  for (const page of ["0", "-1", "1.8", "2e4", "9007199254740991", ["2", "3"]]) {
    assert.deepEqual(parseBrowse("artists", { sort: "newest", page, q: ["a", "b"], platform: "x" }),
      parseBrowse("artists", {}))
  }
  assert.deepEqual(parseBrowse("artists", { sort: "za" }), parseBrowse("artists", {}))
  const works = parseBrowse("works", { sort: "az", q: "x\0" + "y".repeat(200) })
  assert.equal(works.sort, "preview")
  assert.equal(works.q, "x" + "y".repeat(127))
})

// Opt in with a populated index. Read one snapshot so new mints cannot move the boundary.
test("directory pagination and lookup on the real index", {
  skip: process.env.TEST_BROWSE_DB !== "1",
}, async () => {
  assert.ok(process.env.DATABASE_URL)
  const sql = postgres(process.env.DATABASE_URL, {
    prepare: false, max: 1, connection: { default_transaction_read_only: true, statement_timeout: 4000 },
  })
  try {
    await sql.begin("isolation level repeatable read read only", async tx => {
      const read = async (kind: Directory, params: Params) => {
        const { text, values } = browseStatement(kind, parseBrowse(kind, params))
        return tx.unsafe<BrowseRow[]>(text, values)
      }
      for (const kind of ["works", "artists"] as const) {
        const first = await read(kind, {})
        const second = await read(kind, { page: "2" })
        const wallets = first.flatMap(row => row.artist?.startsWith("0x") ? [row.artist] : [])
        const identities = await tx`SELECT address, ens_name FROM ens_identities WHERE address = ANY(${wallets}::text[])`
        const names = new Map(identities.map(row => [row.address, row.ens_name]))
        for (const row of first) {
          if (row.artist?.startsWith("0x")) assert.equal(row.display_name, names.get(row.artist) ?? null)
        }
        const total = first[0].total
        assert.ok(total > 2 * pageSize)
        assert.equal(second[0].total, total)
        const ids = [...first, ...second].map(row => kind === "works" ? row.contract + ":" + row.token_id : row.artist)
        assert.equal(new Set(ids).size, 2 * pageSize)
        const last = await read(kind, { page: String(Math.ceil(total / pageSize)) })
        assert.equal(last.length, total % pageSize || pageSize)
      }
      const [artist] = await read("artists", { platform: "foundation", sort: "recent" })
      assert.ok(artist.artist)
      const matches = await read("artists", { q: artist.artist.toUpperCase() })
      assert.equal(matches.length, 1)
      assert.equal(matches[0].artist, artist.artist)
      const works = await read("works", { q: artist.artist, platform: "foundation", sort: "title" })
      assert.ok(works.length)
      assert.ok(works.every(row => row.platform === "foundation" && row.artist === artist.artist))
    })
  } finally {
    await sql.end()
  }
})
