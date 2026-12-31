import type { Address } from "viem"
import type { CatalogOp } from "./types.ts"
import { isSharedContract } from "./shared-contracts.ts"

export type EntryKey = string
export type ContractMode = "specific" | "whole"
export type ContractOps = { contract: Address; ops: CatalogOp[] }

export function entryKey(op: CatalogOp): EntryKey {
  if (op.kind === "addToken") return `t:${op.contract}:${op.tokenId.toString()}`
  if (op.kind === "addTokenRange") {
    return `r:${op.contract}:${op.start.toString()}-${op.end.toString()}`
  }
  return `c:${op.contract}`
}

/** Entries grouped by contract, without the ones already added this session. */
export function groupOps(ops: CatalogOp[], added: ReadonlySet<EntryKey>): ContractOps[] {
  const groups = new Map<Address, CatalogOp[]>()
  for (const op of ops) {
    if (added.has(entryKey(op)) || added.has(`c:${op.contract}`)) continue
    groups.set(op.contract, [...(groups.get(op.contract) ?? []), op])
  }
  return Array.from(groups, ([contract, ops]) => ({ contract, ops }))
}

/** Whole contract when the source says the artist owns all of it. Shared
 *  platform contracts are always per token, so nobody claims another
 *  artist's work. */
export function contractMode({ contract, ops }: ContractOps, chosen?: ContractMode): ContractMode {
  if (isSharedContract(contract)) return "specific"
  if (chosen) return chosen
  const works = ops.flatMap((op) => op.works)
  return works.length > 0 && works.every((w) => w.claimWholeContract === true)
    ? "whole"
    : "specific"
}

/** Exactly what the artist signs: the ticked rows and nothing else. */
export function selectedOps(
  groups: ContractOps[],
  chosenModes: Record<Address, ContractMode>,
  contracts: ReadonlySet<Address>,
  entries: ReadonlySet<EntryKey>,
): CatalogOp[] {
  return groups.flatMap((group): CatalogOp[] => {
    if (contractMode(group, chosenModes[group.contract]) === "whole") {
      if (!contracts.has(group.contract)) return []
      return [
        {
          kind: "addContract",
          contract: group.contract,
          works: group.ops.flatMap((op) => op.works),
        },
      ]
    }
    return group.ops.filter((op) => entries.has(entryKey(op)))
  })
}
