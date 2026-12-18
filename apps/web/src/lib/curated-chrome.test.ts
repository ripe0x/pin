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
import { chromeForPath } from "./curated-chrome.ts"

const HOMAGE = "0x1111111111111111111111111111111111111111"
const HOMAGE_COLLECTION = "0x2222222222222222222222222222222222222222"
process.env.NEXT_PUBLIC_HOMAGE_MINTER_ADDRESS = HOMAGE
process.env.NEXT_PUBLIC_HOMAGE_COLLECTION_ADDRESS = HOMAGE_COLLECTION

const DEFAULT = chromeForPath("/studio/0xabc/catalog")

test("gallery navigation covers discovery, artist pages and public Studio tools", () => {
  for (const path of [
    "/",
    "/artists",
    "/works",
    "/artist/0xabc",
    "/sites",
    "/backups",
    "/guides",
    "/studio/files",
    "/studio/plan/auction",
    "/studio/plan/collection",
    "/studio",
    "/studio/page-editor",
    "/studio/0xabc/artist-page",
  ])
    assert.deepEqual(chromeForPath(path), { navbar: "gallery", footer: false, padTop: false }, path)
})

test("default chrome is the standard shell", () => {
  assert.deepEqual(DEFAULT, { navbar: "solid", footer: true, padTop: true })
})

test("homage collection page is immersive by slug and by address, any case", () => {
  for (const seg of ["homage", "HOMAGE", HOMAGE, HOMAGE.toUpperCase().replace("0X", "0x")]) {
    const chrome = chromeForPath(`/mint/${seg}`)
    assert.equal(chrome.navbar, "overlay-dark", `/mint/${seg}`)
    assert.equal(chrome.footer, false)
    assert.equal(chrome.padTop, false)
  }
})

test("trailing slash still resolves immersive", () => {
  assert.equal(chromeForPath("/mint/homage/").navbar, "overlay-dark")
})

test("curated piece pages, including homage's, use the gallery shell", () => {
  for (const p of ["/mint/homage/123", `/mint/${HOMAGE}/123`, "/mint/vouch", "/mint/vouch/12"]) {
    assert.deepEqual(chromeForPath(p), { navbar: "gallery", footer: false, padTop: false }, p)
  }
})

test("other routes keep standard chrome", () => {
  for (const p of ["/mint", "/artist/0xabc/log", "/homage"]) {
    assert.deepEqual(chromeForPath(p), DEFAULT, p)
  }
})

test("homage's own /collections/<address> page is immersive, any case, with trailing slash", () => {
  for (const seg of [HOMAGE_COLLECTION, HOMAGE_COLLECTION.toUpperCase().replace("0X", "0x")]) {
    const chrome = chromeForPath(`/collections/${seg}`)
    assert.equal(chrome.navbar, "overlay-dark", `/collections/${seg}`)
    assert.equal(chrome.footer, false)
    assert.equal(chrome.padTop, false)
  }
  assert.equal(chromeForPath(`/collections/${HOMAGE_COLLECTION}/`).navbar, "overlay-dark")
})

test("pre-deploy /collections/homage landing is immersive by slug (env-independent)", () => {
  for (const seg of ["homage", "HOMAGE"]) {
    const chrome = chromeForPath(`/collections/${seg}`)
    assert.equal(chrome.navbar, "overlay-dark", `/collections/${seg}`)
    assert.equal(chrome.footer, false)
    assert.equal(chrome.padTop, false)
  }
})

test("homage token detail + redeem sub-pages are immersive (one segment deep)", () => {
  for (const sub of ["redeem", "3104"]) {
    const chrome = chromeForPath(`/collections/${HOMAGE_COLLECTION}/${sub}`)
    assert.equal(chrome.navbar, "overlay-dark", `/collections/.../${sub}`)
    assert.equal(chrome.footer, false)
    assert.equal(chrome.padTop, false)
  }
  // A token's /live doc is two segments deep — standard chrome.
  assert.deepEqual(chromeForPath(`/collections/${HOMAGE_COLLECTION}/3104/live`), DEFAULT)
})

test("other /collections/<address> pages keep standard chrome", () => {
  assert.deepEqual(chromeForPath("/collections/0x3333333333333333333333333333333333333333"), DEFAULT)
  // Token sub-pages under a NON-homage collection stay standard.
  assert.deepEqual(chromeForPath("/collections/0x3333333333333333333333333333333333333333/7"), DEFAULT)
})

test("public listing, collection and work pages use the gallery shell", () => {
  const GALLERY_SHELL = { navbar: "gallery", footer: false, padTop: false }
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
  // App routes with a numeric second segment keep their own chrome.
  for (const path of ["/editions/5", "/auction/new", "/catalog/12", "/docs/3", "/mint/form-of-solitude/3/live"]) {
    assert.deepEqual(chromeForPath(path), DEFAULT, path)
  }
})
