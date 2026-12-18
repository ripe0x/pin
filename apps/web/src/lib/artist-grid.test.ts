import assert from "node:assert/strict"
import { test } from "node:test"
import sharp from "sharp"
import thumbnails from "../app/share/artist/solitude-thumbnails.json"
import { images } from "./solitude-gallery"
import { artistGrid, cardHeight, maxWorks } from "./artist-grid"

const square = { width: 800, height: 800 }
const tall = { width: 800, height: 1422 }
const wide = { width: 800, height: 450 }

test("no empty slots, duplicates to fill space, or extra tiles beyond the first four", () => {
  assert.deepEqual(artistGrid([]), { width: 0, tiles: [] })
  assert.deepEqual(artistGrid([square]), {
    width: 630, tiles: [{ left: 0, top: 0, width: 630, height: 630, fit: "cover" }],
  })
  const four = [square, square, square, square]
  const grid = artistGrid(four)
  assert.deepEqual(grid.tiles.map(t => [t.left, t.top]), [[0, 0], [318, 0], [0, 318], [318, 318]])
  assert.deepEqual(artistGrid([...four, wide]), grid)
})

test("pair portraits, stack landscapes, and keep the spanning work in its original place", () => {
  assert.equal(artistGrid([tall, tall]).tiles[1].top, 0)
  assert.equal(artistGrid([wide, wide]).tiles[1].left, 0)
  const first = artistGrid([wide, square, square])
  assert.equal(first.tiles[0].width, first.width)
  const last = artistGrid([square, square, wide])
  assert.equal(last.tiles[2].width, last.width)
  assert.ok(last.tiles[2].top > 0)
  const mixed = artistGrid([tall, wide, square, { width: 800, height: 533 }])
  assert.ok(mixed.tiles[0].height > mixed.tiles[0].width)
  assert.ok(mixed.tiles[1].left > 0 && mixed.tiles[1].top === 0)
  assert.ok(mixed.tiles[2].left === 0 && mixed.tiles[2].top > 0)
})

test("protect extreme proportions even when they are the only work", () => {
  for (const work of [{ width: 1, height: 7 }, { width: 6, height: 1 }]) {
    assert.equal(artistGrid([work]).tiles[0].fit, "contain")
  }
})

test("all ordered combinations fill three edges without collisions, slivers, or excessive crops", () => {
  const shapes = [
    { width: 1, height: 7 }, tall, { width: 2, height: 3 }, square,
    { width: 3, height: 2 }, wide, { width: 5, height: 1 }, { width: 6015, height: 1000 },
  ]
  function check(works: typeof shapes) {
    const { width, tiles } = artistGrid(works)
    assert.equal(tiles.length, works.length)
    assert.ok(width >= 432 && 1200 - width >= 444)
    for (const [i, t] of tiles.entries()) {
      assert.ok([t.left, t.top, t.width, t.height].every(Number.isInteger))
      assert.ok(t.width >= 144 && t.height >= 144)
      assert.ok(t.left >= 0 && t.top >= 0 && t.left + t.width <= width && t.top + t.height <= 630)
      const scale = t.width * works[i].height / (t.height * works[i].width)
      if (t.fit === "cover") assert.ok(Math.min(scale, 1 / scale) >= 2 / 3 - 1e-10)
      for (const other of tiles.slice(i + 1)) {
        assert.ok(t.left + t.width + 6 <= other.left || other.left + other.width + 6 <= t.left ||
          t.top + t.height + 6 <= other.top || other.top + other.height + 6 <= t.top)
      }
    }
    // Including half a seam on every side must exactly tile the enlarged panel.
    const area = tiles.reduce((sum, t) => sum + (t.width + 6) * (t.height + 6), 0)
    assert.equal(area, (width + 6) * (630 + 6))
    if (works.length < 4) for (const shape of shapes) check([...works, shape])
  }
  for (const shape of shapes) check([shape])
})

test("the four Form of Solitude card works are distinct, decodable local thumbnails", async () => {
  assert.deepEqual(Object.keys(thumbnails).sort(), images.slice(0, maxWorks).map(id => "https://arweave.net/" + id).sort())
  assert.equal(new Set(Object.values(thumbnails)).size, maxWorks)
  for (const thumbnail of Object.values(thumbnails)) {
    const { info } = await sharp(Buffer.from(thumbnail, "base64")).raw().toBuffer({ resolveWithObject: true })
    assert.deepEqual([info.width, info.height], [cardHeight, cardHeight])
  }
})
