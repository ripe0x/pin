/**
 * Moving a listing takes two transactions: cancel the old one, then create
 * the new one. If the second never lands, the work sits in the artist's
 * wallet, listed nowhere, and both the source marketplace and the V1 house
 * have forgotten it. This keeps the only remaining record of what was moving
 * and on what terms, in this browser, from the moment a cancel is sent until
 * the new auction confirms.
 *
 * The record is a hint. `moveStatus` reads the chain before the interface
 * claims anything about it.
 */
import { erc721Abi, type Address, type Hash, type PublicClient } from "viem"
import { sovereignAuctionHouseAbi } from "@pin/abi"

export type PendingMove = {
  contract: Address
  tokenId: string
  reserveWei: string
  durationSec: number
  /** How to check that the old listing is gone. */
  canceledBy:
    | { kind: "tx"; hash: Hash }
    | { kind: "house"; house: Address; auctionId: string }
}

type Token = Pick<PendingMove, "contract" | "tokenId">
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">

const CHANGED = "pnd:pending-moves"
const storageKey = (owner: string) => `pnd:pending-moves:1:${owner.toLowerCase()}`
export const moveKey = (t: Token) => `${t.contract.toLowerCase()}:${t.tokenId}`

function browserStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null
  }
}

function isMove(m: unknown): m is PendingMove {
  const v = m as PendingMove | null
  return (
    !!v &&
    /^0x[0-9a-fA-F]{40}$/.test(v.contract) &&
    /^\d+$/.test(v.tokenId) &&
    /^\d+$/.test(v.reserveWei) &&
    Number.isSafeInteger(v.durationSec) &&
    v.durationSec > 0 &&
    ((v.canceledBy?.kind === "tx" && /^0x[0-9a-fA-F]{64}$/.test(v.canceledBy.hash)) ||
      (v.canceledBy?.kind === "house" &&
        /^0x[0-9a-fA-F]{40}$/.test(v.canceledBy.house) &&
        /^\d+$/.test(v.canceledBy.auctionId)))
  )
}

export function readMoves(owner: string, store = browserStore()): PendingMove[] {
  try {
    const parsed: unknown = JSON.parse(store?.getItem(storageKey(owner)) ?? "[]")
    return Array.isArray(parsed) ? parsed.filter(isMove) : []
  } catch {
    return []
  }
}

function writeMoves(owner: string, moves: PendingMove[], store: Store | null) {
  try {
    if (moves.length) store?.setItem(storageKey(owner), JSON.stringify(moves))
    else store?.removeItem(storageKey(owner))
  } catch {
    // Storage is full or blocked. The move still works; only recovery after
    // leaving the page is lost.
  }
}

export function saveMove(owner: string, move: PendingMove, store = browserStore()) {
  const rest = readMoves(owner, store).filter((m) => moveKey(m) !== moveKey(move))
  writeMoves(owner, [...rest, move], store)
}

export function clearMoves(owner: string, tokens: Token[], store = browserStore()) {
  const gone = new Set(tokens.map(moveKey))
  writeMoves(owner, readMoves(owner, store).filter((m) => !gone.has(moveKey(m))), store)
}

/** Call when a run ends or a move is resolved, never in the middle of one. */
export function announceMoves() {
  window.dispatchEvent(new Event(CHANGED))
}

export function onMovesAnnounced(listener: () => void) {
  window.addEventListener(CHANGED, listener)
  return () => window.removeEventListener(CHANGED, listener)
}

export type MoveGroup<T extends Token> = {
  key: string
  contract: Address
  reserveWei: bigint
  durationSec: bigint
  moves: T[]
}

/** bulkCreateAuctions applies one reserve and duration to one collection. */
export function groupMoves<T extends Token & { reserveWei: string | bigint; durationSec: number | bigint }>(
  moves: T[],
): MoveGroup<T>[] {
  const groups = new Map<string, MoveGroup<T>>()
  for (const move of moves) {
    const key = `${move.contract.toLowerCase()}-${move.reserveWei}-${move.durationSec}`
    const group = groups.get(key)
    if (group) group.moves.push(move)
    else
      groups.set(key, {
        key,
        contract: move.contract,
        reserveWei: BigInt(move.reserveWei),
        durationSec: BigInt(move.durationSec),
        moves: [move],
      })
  }
  return [...groups.values()]
}

/**
 * - "unlisted": the old listing is gone and the artist holds the work.
 * - "settled": it was listed, sold or sent elsewhere. Nothing to recover.
 * - "unknown": the cancel hasn't confirmed, or a read failed. Say nothing.
 */
export type MoveStatus = "unlisted" | "settled" | "unknown"

export async function moveStatus(
  client: Pick<PublicClient, "readContract" | "getTransactionReceipt">,
  owner: string,
  move: PendingMove,
): Promise<MoveStatus> {
  try {
    if (move.canceledBy.kind === "tx") {
      const receipt = await client.getTransactionReceipt({ hash: move.canceledBy.hash })
      if (receipt.status !== "success") return "settled"
    } else {
      const auction = (await client.readContract({
        address: move.canceledBy.house,
        abi: sovereignAuctionHouseAbi,
        functionName: "auctions",
        args: [BigInt(move.canceledBy.auctionId)],
      })) as readonly unknown[]
      if (BigInt(auction[5] as string) !== 0n) return "unknown"
    }
    const holder = (await client.readContract({
      address: move.contract,
      abi: erc721Abi,
      functionName: "ownerOf",
      args: [BigInt(move.tokenId)],
    })) as string
    return holder.toLowerCase() === owner.toLowerCase() ? "unlisted" : "settled"
  } catch {
    return "unknown"
  }
}
