import { strict as assert } from "node:assert"
import { test } from "node:test"
import postgres from "postgres"
import { browseHref, pageSize, parseBrowse, type Directory, type Params } from "./browse.ts"
import { browseStatement, storedArtistTokensSql, type BrowseRow } from "./browse-query.ts"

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
  assert.equal(works.sort, "artists")
  assert.equal(browseHref("works", parseBrowse("works", { sort: "preview" })), "/works")
  assert.equal(browseHref("works", parseBrowse("works", { sort: "newest" })), "/works?sort=newest")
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
        try {
          return await tx.unsafe<BrowseRow[]>(text, values)
        } catch (error) {
          throw new Error(`Could not read ${kind} ${JSON.stringify(params)}`, { cause: error })
        }
      }
      for (const kind of ["works", "artists"] as const) {
        const first = await read(kind, {})
        const second = await read(kind, { page: "2" })
        if (kind === "works") {
          const credits = [...first, ...second].map(row => row.artist ?? row.contract)
          assert.equal(new Set(credits).size, 2 * pageSize)
        }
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
      // A small platform exercises repeat rounds as well as the first pass.
      const rounds = await read("works", { platform: "surface" })
      const seen = new Map<string | null, number>()
      let turn = 0
      for (const row of rounds) {
        const key = row.artist ?? row.contract
        const rank = (seen.get(key) ?? 0) + 1
        assert.ok(rank >= turn)
        turn = rank
        seen.set(key, rank)
      }
      assert.ok(seen.size > 1 && turn > 1)
      const newest = await read("works", { sort: "newest" })
      for (let i = 1; i < newest.length; i++) {
        assert.ok(BigInt(newest[i - 1].block ?? 0) >= BigInt(newest[i].block ?? 0))
      }

      // A Foundation wallet with historical shared mints, a burn and a
      // separate collection whose previews predate worker coverage.
      const wallet = "0xc1deb3e48461dddc4a4791b11f89d22079d036fe"
      const [cover] = await read("artists", { q: wallet })
      const refs = await tx.unsafe(storedArtistTokensSql, [wallet])
      const ids = new Set(refs.map(r => r.contract + ":" + r.token_id))
      assert.equal(ids.size, refs.length)
      assert.ok(ids.has(cover.contract + ":" + cover.token_id))
      assert.ok(ids.has("0x3b3ee1931dc30c1957379fac9aba94d1c48a5405:128821"))
      assert.ok(!ids.has("0x3b3ee1931dc30c1957379fac9aba94d1c48a5405:24450"))
      assert.ok(ids.has("0x3fc2620216c442a1566856707ebe9cdf99f21a7c:1"))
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
