import { strict as assert } from "node:assert"
import { test } from "node:test"
import { clearMoves, groupMoves, moveStatus, readMoves, saveMove, type PendingMove } from "./pending-moves"

const OWNER = "0xAAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaA"
const NFT = "0x1111111111111111111111111111111111111111"
const HASH = `0x${"ab".repeat(32)}` as const
const move = (tokenId: string, over: Partial<PendingMove> = {}): PendingMove => ({
  contract: NFT, tokenId, reserveWei: "100", durationSec: 86400,
  canceledBy: { kind: "tx", hash: HASH }, ...over,
})
function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  }
}
type Reads = { receipt?: "success" | "reverted" | null; seller?: string; holder?: string }
const client = ({ receipt = "success", seller = "0x0", holder = OWNER }: Reads) =>
  ({
    getTransactionReceipt: async () => {
      if (!receipt) throw new Error("not found")
      return { status: receipt }
    },
    readContract: async ({ functionName }: { functionName: string }) =>
      functionName === "ownerOf" ? holder : [1n, NFT, 0n, 0n, 1n, seller],
  }) as never

test("moves survive a round trip, keyed by owner and token", () => {
  const store = memory()
  saveMove(OWNER, move("1"), store)
  saveMove(OWNER, move("2"), store)
  saveMove(OWNER, move("1", { reserveWei: "200" }), store)
  assert.deepEqual(readMoves(OWNER.toLowerCase(), store).map((m) => [m.tokenId, m.reserveWei]), [["2", "100"], ["1", "200"]])
  assert.deepEqual(readMoves(NFT, store), [])
  clearMoves(OWNER, [move("1"), move("2")], store)
  assert.equal(store.data.size, 0)
})

test("damaged or blocked storage reads as empty", () => {
  const key = `pnd:pending-moves:1:${OWNER.toLowerCase()}`
  assert.deepEqual(readMoves(OWNER, memory({ [key]: "{nope" })), [])
  assert.deepEqual(readMoves(OWNER, memory({ [key]: JSON.stringify([{ contract: "x" }, null]) })), [])
  assert.deepEqual(readMoves(OWNER, null), [])
  const blocked = { ...memory(), setItem: () => { throw new Error("quota") } }
  assert.doesNotThrow(() => saveMove(OWNER, move("1"), blocked))
})

test("works group only when collection, reserve and duration all match", () => {
  const groups = groupMoves([move("1"), move("2"), move("3", { reserveWei: "5" }), move("4", { durationSec: 1 })])
  assert.deepEqual(groups.map((g) => g.moves.map((m) => m.tokenId)), [["1", "2"], ["3"], ["4"]])
})

test("only a confirmed cancel with the work back in the wallet is unlisted", async () => {
  const viaHouse = move("1", { canceledBy: { kind: "house", house: NFT, auctionId: "7" } })
  assert.equal(await moveStatus(client({}), OWNER, move("1")), "unlisted")
  assert.equal(await moveStatus(client({ receipt: null }), OWNER, move("1")), "unknown")
  assert.equal(await moveStatus(client({ receipt: "reverted" }), OWNER, move("1")), "settled")
  assert.equal(await moveStatus(client({ holder: NFT }), OWNER, move("1")), "settled")
  assert.equal(await moveStatus(client({}), OWNER, viaHouse), "unlisted")
  assert.equal(await moveStatus(client({ seller: OWNER }), OWNER, viaHouse), "unknown")
})
