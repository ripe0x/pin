import { test } from "node:test"
import { strict as assert } from "node:assert"
import { arrangeGallery, artistDirectory, distinctWorks, mintLine, surfaceMintState } from "./discovery.ts"
import { editorialWorks } from "./discovery-editorial.ts"

test("the central work keeps its proportions and position for mixed formats", () => {
  const formats = [0.15, 0.5, 2 / 3, 1, 3 / 2, 2, 2378 / 530]
  for (const center of formats) {
    for (const left of formats) {
      for (const right of formats) {
        const [before, main, after] = arrangeGallery(1440, 617, 45, center, left, right)
        assert.equal(main.x, 0)
        assert.ok(Math.abs(main.width / main.height - center) < 1e-10)
        assert.ok(main.height <= 617 && main.width <= 1350)
        if (before && after) {
          assert.ok(before.x + before.width / 2 < -main.width / 2)
          assert.ok(after.x - after.width / 2 > main.width / 2)
          assert.ok(before.x - before.width / 2 >= -675.00001)
          assert.ok(after.x + after.width / 2 <= 675.00001)
          assert.ok(Math.abs(before.width * before.height - after.width * after.height) < 1e-8)
        } else {
          assert.equal(before, null)
          assert.equal(after, null)
        }
      }
    }
  }
})

test("phones, panoramas and short windows show just the selected work", () => {
  for (const [width, height, ratio] of [[390, 519, 2 / 3], [1440, 617, 2378 / 530], [960, 204, 1]]) {
    const [left, main, right] = arrangeGallery(width, height, 20, ratio, 1, 1)
    assert.equal(left, null)
    assert.equal(right, null)
    assert.ok(main.width <= width - 40)
    assert.ok(main.height <= height)
  }
})

test("gallery shows both sides with mixed orientation on wide screens", () => {
  const [left, middle, right] = arrangeGallery(1440, 617, 45, 2 / 3, 1.5, 0.7)
  assert.ok(left && right)
  assert.ok(left.width > left.height && right.width < right.height)
  assert.ok(middle.height > left.height && middle.height > right.height)
})

test("editorial selections link to real work pages with distinct creator links", () => {
  const works = editorialWorks()
  assert.equal(distinctWorks([...works, ...works]).length, works.length)
  for (const work of works) {
    assert.ok(work.artist)
    assert.match(work.image, /^(https:\/\/|\/)/)
    assert.match(work.href, /^\/(0x[\da-f]{40}\/\d+|collections\/homage|archive\/singularity|mint\/form-of-solitude)$/)
    assert.equal(work.auction, undefined)
  }
  const artists = artistDirectory(works)
  assert.equal(artists.filter(work => work.artist.name === "b888b.eth").length, 1)
  assert.equal(artists.find(work => work.artist.name === "b888b.eth")?.title, "Departure")
})

test("editorial, ENS and wallet searches share one profile without losing the first credit", () => {
  const works = editorialWorks()
  const address = "0xcb43078c32423f5348cab5885911c3b5fae217f9"
  const href = "/artist/" + address
  const cover = works.find(work => work.href === "/collections/homage")!
  const indexed = { ...cover, artist: { name: "ripe0x.eth", address, href } }
  const published = { ...cover, artist: { name: "Studio", address, href } }
  for (const entries of [[...works, indexed], [published, ...works, indexed]]) {
    const row = artistDirectory(entries).filter(work => work.artist.href === href)
    assert.equal(row.length, 1)
    assert.equal(row[0].artist.name, entries[0] === published ? "Studio" : "ripe")
    assert.equal(row[0].artist.ens, "ripe0x.eth")
    for (const term of ["ripe", "RIPE0X.ETH", address]) {
      assert.deepEqual(artistDirectory(entries, term).map(work => work.artist.href), [href])
    }
  }
  assert.equal(cover.artist?.name, "ripe")
  assert.equal(indexed.artist.name, "ripe0x.eth")
})

test("an identical label never merges distinct wallets or grants an ENS alias", () => {
  const [first, second] = editorialWorks()
  const works = [first, second].map(work => ({ ...work, artist: { ...work.artist!, name: "ripe0x.eth" } }))
  const rows = artistDirectory(works, "ripe0x.eth")
  assert.equal(rows.length, 2)
  assert.notEqual(rows[0].artist.href, rows[1].artist.href)
  assert.ok(rows.every(row => !row.artist.ens))
})

test("mint line names the state a collector can act on", () => {
  const snap = { minted: "17", cap: "256", mintStart: "100", mintEnd: "200" }
  assert.deepEqual(mintLine(snap, 50), { state: "Mint upcoming", count: "17 of 256 minted", open: true })
  assert.deepEqual(mintLine(snap, 150), { state: "Minting now", count: "17 of 256 minted", open: true })
  assert.deepEqual(mintLine(snap, 200), { state: "Mint closed", count: "17 of 256 minted", open: false })
  assert.equal(mintLine({ ...snap, minted: "256" }, 150).state, "Minted out")
  assert.deepEqual(mintLine({ minted: "3", cap: "0", mintStart: "0", mintEnd: "0" }, 150),
    { state: "Minting now", count: "3 minted", open: true })
})

test("generic collection cards do not advertise an unsupported or unknown sale", () => {
  const legacy = { primitiveV2: false, minted: 2n, cfg: { supplyCap: 3n }, sale: null }
  assert.equal(surfaceMintState(legacy, 100), "Collection")
  assert.equal(surfaceMintState({ ...legacy, primitiveV2: true }, 100), "Collection")
  const sale = { mintStart: 0n, mintEnd: 0n }
  assert.equal(surfaceMintState({ ...legacy, sale }, 100), "Minting now")
  assert.equal(surfaceMintState({ ...legacy, primitiveV2: true, sale }, 100), "Collection")
  assert.equal(surfaceMintState({ ...legacy, minted: 3n }, 100), "Minted out")
})
