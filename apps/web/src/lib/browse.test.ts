import { strict as assert } from "node:assert"
import { test } from "node:test"
import postgres from "postgres"
import { INDEXER_SCHEMA as schema } from "./indexer-schema.ts"
import { solitudeToken } from "./solitude-gallery.ts"
import { browseHref, pageSize, parseBrowse, type Directory, type Params } from "./browse.ts"
import { browseStatement, directoryStatement, storedArtistTokensSql, type BrowseRow } from "./browse-query.ts"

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

test("PND activity is the default artist order and both alternate sorts keep the same eligibility rule", () => {
  const activity = parseBrowse("artists", {})
  assert.equal(activity.sort, "activity")
  for (const sort of ["activity", "az", "recent"]) {
    const query = parseBrowse("artists", { sort })
    assert.equal(browseHref("artists", query), sort === "activity" ? "/artists" : "/artists?sort=" + sort)
    const { text } = browseStatement("artists", query)
    assert.doesNotMatch(text, /\b(?:artist_seeds|known_artists|pnd_bids|token_pins)\b/)
    assert.match(text, /owner_confirmed IS TRUE/)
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

test("stored directory search binds user text and keeps LIKE wildcards literal", () => {
  const query = parseBrowse("works", { q: "50%_A\\b", platform: "mint", page: "3" })
  const { text, values } = directoryStatement("works", query)
  assert.equal(text.includes(query.q), false)
  assert.deepEqual(values, [pageSize, 2 * pageSize, "mint", "%50\\%\\_a\\\\b%", "50%_A\\b"])
  assert.equal(directoryStatement("works", parseBrowse("works", { q: "#12" })).values.at(-1), "12")
  assert.doesNotMatch(directoryStatement("works", parseBrowse("works", {})).text, /WHERE (?!token_contract)/)
})

// Opt in with a populated index. Read one snapshot so new mints cannot move the boundary.
test("directory pagination and lookup on the real index", {
  skip: process.env.TEST_BROWSE_DB !== "1",
}, async () => {
  assert.ok(process.env.DATABASE_URL)
  const sql = postgres(process.env.DATABASE_URL, {
    // Match the serverless query budget and planner settings in db.ts.
    prepare: false, max: 1, connection: { default_transaction_read_only: true, statement_timeout: 4000, jit: "off" },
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
      // Independently reconstruct public artist actions. A winning bid, an
      // external mint and a name on an unconfirmed collection don't qualify.
      const actions = await tx.unsafe<{ artist: string }[]>(`
        WITH actions AS (
          SELECT owner AS artist, created_at_block AS block FROM ${schema}.pnd_houses
          UNION ALL SELECT h.owner, a.created_at_block
            FROM ${schema}.pnd_auctions a JOIN ${schema}.pnd_houses h USING (house)
          UNION ALL SELECT artist, block_number FROM ${schema}.catalog_contracts
          UNION ALL SELECT artist, block_number FROM ${schema}.catalog_tokens
          UNION ALL SELECT artist, block_number FROM ${schema}.catalog_ranges
          UNION ALL SELECT CASE WHEN collection = $1 THEN 'anton-dubrovin'
            WHEN owner_renounced THEN launch_owner ELSE owner END, created_at_block
            FROM ${schema}.collections WHERE owner_confirmed
        )
        SELECT artist FROM actions WHERE artist <> '0x0000000000000000000000000000000000000000'
        GROUP BY artist ORDER BY max(block) DESC, artist`, [solitudeToken])
      // Check every result against the action set, then verify each
      // exclusion against the wallet page's unpaginated inventory.
      const all = browseStatement("artists", parseBrowse("artists", {}))
      all.values[2] = actions.length + 1
      const listed = await tx.unsafe<BrowseRow[]>(all.text, all.values)
      const participants = new Set(actions.map(r => r.artist))
      const eligible = new Set(listed.map(r => r.artist))
      assert.ok(listed.every(r => r.artist && r.contract && r.token_id))
      assert.deepEqual(listed.map(r => r.artist), [...participants].filter(a => eligible.has(a)))
      const excluded = [...participants].filter(a => !eligible.has(a))
      for (const address of excluded) {
        assert.equal((await tx.unsafe(storedArtistTokensSql, [address])).length, 0, address)
      }
      if (excluded.length) {
        assert.equal((await read("artists", { q: excluded[0], sort: "recent" })).length, 0)
      }
      for (const kind of ["works", "artists"] as const) {
        const first = await read(kind, {})
        const second = await read(kind, { page: "2" })
        if (kind === "works") {
          const credits = [...first, ...second].map(row => row.artist ?? row.contract)
          assert.equal(new Set(credits).size, 2 * pageSize)
        } else {
          assert.equal(first[0].total, eligible.size)
          assert.deepEqual([...first, ...second].map(r => r.artist), [...eligible].slice(0, 2 * pageSize))
          const [outside] = await tx.unsafe(`
            SELECT creator FROM fnd_shared_mints_seed
            WHERE creator <> ALL($1::text[]) LIMIT 1`, [[...participants]])
          assert.ok(outside?.creator)
          assert.equal((await read("artists", { q: outside.creator, platform: "foundation" })).length, 0)
          const az = await read("artists", { sort: "az" })
          assert.equal(az[0].total, eligible.size)
          assert.ok(az.every(r => r.contract && eligible.has(r.artist)))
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
      const matchesWallet = await read("artists", { q: wallet })
      assert.equal(matchesWallet.length, Number(participants.has(wallet)))
      const [cover] = await read("works", { q: wallet })
      // This artist has only a few shared mints. A full history scan here
      // means the single-wallet predicate no longer reaches the source tables.
      const plan = await tx.unsafe("EXPLAIN " + storedArtistTokensSql, [wallet])
      assert.doesNotMatch(plan.map(row => row["QUERY PLAN"]).join("\n"),
        /Seq Scan on (?:fnd_shared_mints_seed|srv2_artist_tokens|token_metadata)\b/)
      const refs = await tx.unsafe(storedArtistTokensSql, [wallet])
      const ids = new Set(refs.map(r => r.contract + ":" + r.token_id))
      assert.equal(ids.size, refs.length)
      assert.ok(ids.has(cover.contract + ":" + cover.token_id))
      assert.ok(ids.has("0x3b3ee1931dc30c1957379fac9aba94d1c48a5405:128821"))
      assert.ok(!ids.has("0x3b3ee1931dc30c1957379fac9aba94d1c48a5405:24450"))
      assert.ok(ids.has("0x3fc2620216c442a1566856707ebe9cdf99f21a7c:1"))
      const [artist] = await read("artists", { platform: "foundation", sort: "recent" })
      assert.ok(artist.artist && eligible.has(artist.artist))
      const foundation = await read("artists", { platform: "foundation" })
      assert.ok(foundation.every(r => r.contract && r.platform === "foundation" && eligible.has(r.artist)))
      const covers = await tx.unsafe(storedArtistTokensSql, [artist.artist])
      assert.ok(covers.some(r => r.contract === artist.contract && r.token_id === artist.token_id))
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
