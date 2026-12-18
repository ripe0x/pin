import { test } from "node:test"
import assert from "node:assert/strict"
import { SurfaceStatus, isMintable, isPrimitiveV2IndexedRow, isPrimitiveV2Live, lifecycleStatus } from "./collection.ts"

const NOW = 1_800_000_000
const FUTURE = BigInt(NOW + 86_400)
const PAST = BigInt(NOW - 86_400)
const win = (mintStart: bigint, mintEnd: bigint, supplyCap = 0n) => ({ mintStart, mintEnd, supplyCap })

// ── lifecycleStatus ─────────────────────────────────────────────────────────

test("lifecycleStatus: open, scheduled, ended window, sold out", () => {
  assert.equal(lifecycleStatus(win(0n, 0n), 0n, NOW), SurfaceStatus.Open)
  assert.equal(lifecycleStatus(win(PAST, FUTURE), 0n, NOW), SurfaceStatus.Open)
  assert.equal(lifecycleStatus(win(FUTURE, 0n), 0n, NOW), SurfaceStatus.Scheduled)
  assert.equal(lifecycleStatus(win(FUTURE, FUTURE + 10n), 0n, NOW), SurfaceStatus.Scheduled)
  assert.equal(lifecycleStatus(win(PAST, PAST + 10n), 0n, NOW), SurfaceStatus.Closed)
  assert.equal(lifecycleStatus(win(0n, 0n, 5n), 5n, NOW), SurfaceStatus.Closed)
})

test("lifecycleStatus: an ended window is Closed even when mintStart is ahead", () => {
  assert.equal(lifecycleStatus(win(FUTURE, 1n), 0n, NOW), SurfaceStatus.Closed)
  assert.equal(isMintable(win(FUTURE, 1n), 0n, NOW), false)
})

test("isPrimitiveV2IndexedRow: protocol_version 2 counts only from the token-factory schema", () => {
  // Token-factory rows carry a boolean owner_confirmed (renounced or not).
  assert.equal(isPrimitiveV2IndexedRow({ protocolVersion: 2, ownerConfirmed: true }), true)
  assert.equal(isPrimitiveV2IndexedRow({ protocolVersion: 2, ownerConfirmed: false }), true)
  // An older schema's 2 is the superseded SurfaceFactoryV2: no column, or null.
  assert.equal(isPrimitiveV2IndexedRow({ protocolVersion: 2 }), false)
  assert.equal(isPrimitiveV2IndexedRow({ protocolVersion: 2, ownerConfirmed: null }), false)
  assert.equal(isPrimitiveV2IndexedRow({ protocolVersion: 1, ownerConfirmed: null }), false)
  assert.equal(isPrimitiveV2IndexedRow({ protocolVersion: 1 }), false)
})

test("isPrimitiveV2Live: version() 2 alone does not take the v2 path", () => {
  assert.equal(isPrimitiveV2Live({ version: 2, tokenFactoryInstance: true }), true)
  // The superseded Sepolia SurfaceV2: version 2, not a token-factory clone.
  assert.equal(isPrimitiveV2Live({ version: 2, tokenFactoryInstance: false }), false)
  // No token factory configured, or its read failed: stay on the v1 path.
  assert.equal(isPrimitiveV2Live({ version: 2, tokenFactoryInstance: null }), false)
  assert.equal(isPrimitiveV2Live({ version: 1, tokenFactoryInstance: null }), false)
  assert.equal(isPrimitiveV2Live({ version: null, tokenFactoryInstance: true }), false)
})
