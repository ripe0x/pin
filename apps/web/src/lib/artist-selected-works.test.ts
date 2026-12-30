import assert from "node:assert/strict"
import { test } from "node:test"
import { selectArtistWorks } from "./artist-selected-works"

function work(id: number, contract: string, title: string, collected = false) {
  return {
    contract, title, collected, tokenId: String(id), surface: false,
    imageUrl: `https://pnd.fyi/cdn/media-cache/v1/ab/ab${String(id).padStart(62, "0")}.webp`,
  }
}

test("keeps the latest, favors collected work, and spreads four slots across collections", () => {
  const picks = selectArtistWorks([
    work(1, "a", "Latest"), work(2, "a", "Earlier", true), work(3, "b", "Other"),
    work(4, "c", "Third", true), work(5, "d", "Fourth"), work(6, "e", "Fifth"),
  ])
  assert.deepEqual(picks.map(w => w.tokenId), ["1", "4", "3", "5"])
  assert.ok(!("collected" in picks[0]))
})

test("a shared contract can contribute distinct works without repeating numbered outputs or images", () => {
  const first = work(1, "a", "Set #1")
  const picks = selectArtistWorks([first, work(2, "a", "Set #2"),
    { ...work(3, "b", "Duplicate"), imageUrl: first.imageUrl }, work(4, "a", "Portrait")])
  assert.deepEqual(picks.map(w => w.tokenId), ["1", "4"])
})

test("empty catalogs and unverified source URLs produce no tiles", () => {
  assert.deepEqual(selectArtistWorks([]), [])
  assert.deepEqual(selectArtistWorks([{ ...work(1, "a", "Raw"), imageUrl: "https://example.org/raw" }]), [])
})
