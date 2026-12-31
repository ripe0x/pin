import { zeroAddress } from "viem"
import type { ProvenanceEntry } from "@/components/Provenance"
import { shortAddress } from "./collection"
import type { WorkHistory, WorkMove, WorkSale } from "./work-record"

/**
 * One timeline from transfers and auction sales, newest first.
 *
 * An auction moves the token twice: into the house when listed, and out to the
 * winner when settled. Those legs are left out. The sale itself says it better,
 * and a live auction is already shown on the page. The settling leg is found by
 * its transaction, the others by the house's address.
 */
export function provenanceEntries(
  { moves, mints, sales, names }: Pick<WorkHistory, "moves" | "mints" | "sales" | "names">,
  isErc1155: boolean,
  activeMarket?: string | null,
): ProvenanceEntry[] {
  const name = (address: string) => names[address.toLowerCase()] ?? shortAddress(address)
  const moved = (move: WorkMove): ProvenanceEntry => ({
    event: move.from === zeroAddress ? "Minted" : "Transferred",
    from: move.from,
    fromHandle: name(move.from),
    to: move.to,
    toHandle: name(move.to),
    timestamp: Number(move.time),
    txHash: move.tx,
    ...(move.amount !== null && { amount: BigInt(move.amount) }),
  })
  // Auctions here are ERC721 only.
  if (isErc1155) return mints.map(moved)
  if (!sales.length) return moves.map(moved)

  const settlements = new Set(sales.flatMap((sale) => sale.tx ? [sale.tx.toLowerCase()] : []))
  const houses = new Set(sales.map((sale) => sale.market.toLowerCase()))
  if (activeMarket) houses.add(activeMarket.toLowerCase())
  const kept = moves.filter((move) =>
    !settlements.has(move.tx.toLowerCase()) &&
    !houses.has(move.from.toLowerCase()) && !houses.has(move.to.toLowerCase()))

  const sold = (sale: WorkSale): ProvenanceEntry => ({
    event: "Sold",
    from: sale.from,
    fromHandle: name(sale.from),
    to: sale.to,
    toHandle: name(sale.to),
    timestamp: Number(sale.time),
    txHash: sale.tx ?? "",
    auctionHref: `/auction/${sale.market}/${sale.auction}`,
    priceWei: BigInt(sale.amount),
    salePlatform: sale.source,
  })
  return [...kept.map(moved), ...sales.map(sold)].sort((a, b) => b.timestamp - a.timestamp)
}
