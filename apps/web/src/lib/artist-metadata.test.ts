import assert from "node:assert/strict"
import { test } from "node:test"
import { artistMetadata, directory, workCount } from "./artist-metadata"

test("profile, canonical and both social cards share one lowercase identity", () => {
  const id = "0xcb43078c32423f5348cab5885911c3b5fae217f9"
  const meta = artistMetadata({
    id: id.toUpperCase(), name: "ripe0x.eth", description: "Works by ripe0x.eth", revision: 3,
  })
  assert.equal(meta.alternates?.canonical, "https://pnd.fyi/artist/" + id)
  assert.equal(meta.openGraph?.url, meta.alternates?.canonical)
  assert.equal(meta.openGraph?.description, meta.description)
  assert.equal(meta.twitter?.description, meta.description)
  assert.deepEqual(meta.twitter?.images, meta.openGraph?.images)
  assert.deepEqual(meta.openGraph?.images, [{
    url: "https://pnd.fyi/share/artist/" + id + "?v=grid-3",
    width: 1200, height: 630, type: "image/png", alt: "ripe0x.eth on PND",
  }])
  assert.equal(meta.robots, undefined)
})

test("editorial pages and the directory have distinct canonical URLs and cards", () => {
  const index = artistMetadata(directory)
  const anton = artistMetadata({ id: "anton-dubrovin", name: "Anton Dubrovin", description: "Form of Solitude" })
  assert.equal(index.openGraph?.url, "https://pnd.fyi/artists")
  assert.equal(anton.openGraph?.url, "https://pnd.fyi/artist/anton-dubrovin")
  assert.notDeepEqual(anton.openGraph?.images, index.openGraph?.images)
  assert.deepEqual(artistMetadata({ ...directory, empty: true }).robots, { index: false, follow: false })
  assert.equal(workCount(1), "1 work")
  assert.equal(workCount(2402), "2,402 works")
})
