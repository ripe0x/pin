/**
 * Run with: node --experimental-strip-types --test apps/web/src/lib/curated-chrome.test.ts
 *
 * Chrome resolution for curated immersive pages. Same zero-framework pattern
 * as mint-phases.test.ts. Node's strip-types runner can only load leaf
 * modules with explicit extensions, so this can't import the descriptor
 * registry (mint-collections.ts uses bundler-style extensionless imports) —
 * the registry↔chrome sync contract is documented in both files: a descriptor
 * that sets `customLayout` MUST have its slug + address mapped here.
 *
 * Env is set BEFORE the dynamic import: curated-chrome.ts reads
 * NEXT_PUBLIC_HOMAGE_MINTER_ADDRESS at module scope (the sovereign-rebuild's
 * mint engine — the descriptor's primary `address` — not the separate pooled
 * collection). NEXT_PUBLIC_HOMAGE_COLLECTION_ADDRESS is the pooled
 * collection's own address, read separately for the /collections/<addr> branch.
 */

import { strict as assert } from "node:assert"
import { test } from "node:test"
import { chromeForPath, discoverSection, studioSection, usesWallet } from "./curated-chrome.ts"

const HOMAGE = "0x1111111111111111111111111111111111111111"
const HOMAGE_COLLECTION = "0x2222222222222222222222222222222222222222"
process.env.NEXT_PUBLIC_HOMAGE_MINTER_ADDRESS = HOMAGE
process.env.NEXT_PUBLIC_HOMAGE_COLLECTION_ADDRESS = HOMAGE_COLLECTION

const DEFAULT = chromeForPath("/docs")

test("gallery navigation covers discovery, artist pages and public Studio tools", () => {
  for (const path of [
    "/",
    "/artists",
    "/works",
    "/artist/0xabc",
    "/sites",
    "/guides",
    "/studio",
    "/studio/create",
    "/tbd",
    "/studio/0xabc/tbd",
  ])
    assert.deepEqual(chromeForPath(path), { navbar: "gallery" }, path)
})

test("docs and unknown paths use the shared shell", () => {
  assert.deepEqual(DEFAULT, { navbar: "gallery" })
})

test("homage collection page is immersive by slug and by address, any case", () => {
  for (const seg of ["homage", "HOMAGE", HOMAGE, HOMAGE.toUpperCase().replace("0X", "0x")]) {
    const chrome = chromeForPath(`/mint/${seg}`)
    assert.equal(chrome.navbar, "overlay-dark", `/mint/${seg}`)
  }
})

test("trailing slash still resolves immersive", () => {
  assert.equal(chromeForPath("/mint/homage/").navbar, "overlay-dark")
})

test("curated piece pages, including homage's, use the gallery shell", () => {
  for (const p of ["/mint/homage/123", `/mint/${HOMAGE}/123`, "/mint/vouch", "/mint/vouch/12"]) {
    assert.deepEqual(chromeForPath(p), { navbar: "gallery" }, p)
  }
})

test("other routes use the shared shell", () => {
  for (const p of ["/mint", "/artist/0xabc/log", "/homage", "/not-a-page"]) {
    assert.deepEqual(chromeForPath(p), DEFAULT, p)
  }
})

test("homage's own /collections/<address> page is immersive, any case, with trailing slash", () => {
  for (const seg of [HOMAGE_COLLECTION, HOMAGE_COLLECTION.toUpperCase().replace("0X", "0x")]) {
    const chrome = chromeForPath(`/collections/${seg}`)
    assert.equal(chrome.navbar, "overlay-dark", `/collections/${seg}`)
  }
  assert.equal(chromeForPath(`/collections/${HOMAGE_COLLECTION}/`).navbar, "overlay-dark")
})

test("pre-deploy /collections/homage landing is immersive by slug (env-independent)", () => {
  for (const seg of ["homage", "HOMAGE"]) {
    const chrome = chromeForPath(`/collections/${seg}`)
    assert.equal(chrome.navbar, "overlay-dark", `/collections/${seg}`)
  }
})

test("homage token detail + redeem sub-pages are immersive (one segment deep)", () => {
  for (const sub of ["redeem", "3104"]) {
    const chrome = chromeForPath(`/collections/${HOMAGE_COLLECTION}/${sub}`)
    assert.equal(chrome.navbar, "overlay-dark", `/collections/.../${sub}`)
  }
  // A token's /live doc is two segments deep — shared shell.
  assert.deepEqual(chromeForPath(`/collections/${HOMAGE_COLLECTION}/3104/live`), DEFAULT)
})

test("public tools, records, reading pages and owner workspaces share gallery navigation", () => {
  const collection = "/collections/0x3333333333333333333333333333333333333333"
  for (const path of [
    collection, collection + "/7", collection + "/batch/0",
    "/catalog", "/catalog/12", "/dependency", "/dependency/artist.eth", "/auction/new",
    "/preserve", "/muri", "/delist", "/guides/delist", "/about", "/log", "/archive/singularity",
    ...["", "/auctions", "/catalog", "/catalog/import", "/collections", "/create", "/listings",
      "/migrate", "/mint-gate", "/sale", "/site"].map((suffix) => "/studio/0xabc" + suffix),
  ]) {
    assert.deepEqual(chromeForPath(path), chromeForPath("/"), path)
    assert.deepEqual(chromeForPath(path + "/"), chromeForPath("/"), path)
  }
})

test("public listing, collection and work pages use the gallery shell", () => {
  const GALLERY_SHELL = { navbar: "gallery" }
  for (const path of [
    "/auctions",
    "/collections",
    "/mint/form-of-solitude",
    "/mint/form-of-solitude/3",
    "/0x5f7a68f0549464dd524ab5670f6d83c26f2d48a0/79",
    "/somefoundationhandle/12",
    "/auction/0x710ca1cfb6a82f192f41ab567678c263e3f22453/5",
    "/auction/0xcda72070e455bb31c7690a170224ce43623d0b6f/fnd-7",
  ]) {
    assert.deepEqual(chromeForPath(path), GALLERY_SHELL, path)
  }
  // So do app routes with a numeric second segment.
  for (const path of ["/editions/5", "/collections/deploy/homage", "/docs/3", "/mint/form-of-solitude/3/live"]) {
    assert.deepEqual(chromeForPath(path), DEFAULT, path)
  }
})

test("Studio keeps the same section from direct entry to the owner tools", () => {
  const owner = "/studio/0xabc"
  for (const path of ["/auction/new", owner + "/auctions", owner + "/listings", owner + "/migrate"]) {
    assert.equal(studioSection(path), "Sales")
  }
  for (const path of ["/studio/collections", "/studio/create", owner + "/create", owner + "/mint-gate", owner + "/sale", owner + "/collections"]) {
    assert.equal(studioSection(path), "Collections")
  }
  assert.equal(studioSection(owner + "/catalog/import"), "My work")
  assert.equal(studioSection(owner + "/site"), "Sales")
  assert.equal(studioSection("/preserve"), "My work")
  assert.equal(studioSection("/dependency"), null)
  assert.equal(studioSection("/sites"), null)
  assert.equal(studioSection(owner + "/tbd"), null)
  assert.equal(studioSection("/tbd/create"), null)
  assert.equal(discoverSection("/tbd/create"), "/tbd")
  assert.equal(studioSection("/dependency/artist.eth"), null)
  assert.equal(studioSection("/collections"), null)
})

test("auction setup selects public Auctions and Studio Sales", () => {
  for (const path of ["/auction/new", "/auction/new/", "/auction/new?tokenId=1"]) {
    assert.equal(discoverSection(path), "/auctions")
    assert.equal(studioSection(path), "Sales")
  }
  assert.equal(discoverSection("/artist/artist.eth"), "/artists")
  assert.equal(discoverSection("/collections/0xabc/1"), "/collections")
  assert.notEqual(discoverSection("/studio/0xabc/auctions"), "/auctions")
})

test("only browsing and reading pages go without wallet code", () => {
  for (const path of ["/", "/works", "/artists/", "/auctions", "/about", "/docs", "/docs/surface/overview"]) {
    assert.equal(usesWallet(path), false, path)
  }
  for (const path of ["/studio", "/auction/new", "/collections/0xabc", "/mint/homage", "/artist/a.eth", "/0xabc/1", "/sites", "/preserve", "/not-a-page"]) {
    assert.equal(usesWallet(path), true, path)
  }
})
