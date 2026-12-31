import test from "node:test"
import assert from "node:assert/strict"
import type { Address } from "viem"
import type { CatalogOp } from "./types.ts"
import { entryKey, groupOps, selectedOps } from "./selection.ts"

const A = "0x1111111111111111111111111111111111111111" as Address
const B = "0x2222222222222222222222222222222222222222" as Address
const FND = "0x3b3ee1931dc30c1957379fac9aba94d1c48a5405" as Address // shared

const token = (contract: Address, id: bigint, whole = false): CatalogOp => ({
  kind: "addToken",
  contract,
  tokenId: id,
  works: [{ id: `${contract}:${id}`, title: "x", chainId: 1, contract, tokenId: id, claimWholeContract: whole }],
})
const none = new Set<string>()
const keys = (ops: CatalogOp[]) => ops.map(entryKey)

test("nothing ticked signs nothing", () => {
  const groups = groupOps([token(A, 1n, true), token(FND, 1n)], none)
  assert.deepEqual(selectedOps(groups, {}, new Set(), none), [])
})

test("only ticked collections and tokens are signed", () => {
  const groups = groupOps([token(A, 1n, true), token(B, 1n, true), token(FND, 1n), token(FND, 2n)], none)
  const ops = selectedOps(groups, {}, new Set([B]), new Set([`t:${FND}:2`]))
  assert.deepEqual(keys(ops), [`c:${B}`, `t:${FND}:2`])
})

test("a shared contract is never claimed whole", () => {
  const groups = groupOps([token(FND, 1n, true)], none)
  assert.deepEqual(selectedOps(groups, { [FND]: "whole" }, new Set([FND]), none), [])
})

test("the chosen scope decides which ticks count", () => {
  const groups = groupOps([token(A, 1n)], none)
  const entries = new Set([`t:${A}:1`])
  assert.deepEqual(keys(selectedOps(groups, {}, new Set(), entries)), [`t:${A}:1`])
  assert.deepEqual(keys(selectedOps(groups, { [A]: "whole" }, new Set([A]), entries)), [`c:${A}`])
})

test("entries confirmed in an earlier batch are not signed again", () => {
  const all = [token(A, 1n, true), token(A, 2n, true), token(FND, 1n), token(FND, 2n)]
  const groups = groupOps(all, new Set([`c:${A}`, `t:${FND}:1`]))
  const ops = selectedOps(groups, {}, new Set([A]), new Set([`t:${FND}:1`, `t:${FND}:2`]))
  assert.deepEqual(keys(ops), [`t:${FND}:2`])
})
