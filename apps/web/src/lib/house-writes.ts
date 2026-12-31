import {
  getTransactionReceipt,
  readContract,
  waitForTransactionReceipt,
  writeContract,
  type Config,
} from "@wagmi/core"
import { erc721Abi, type Address, type Hash } from "viem"
import { sovereignAuctionHouseAbi, sovereignAuctionHouseV2Abi } from "@pin/abi"

/**
 * wagmi throws the same way for a reverted transaction and for one it lost
 * track of. Only the first is safe to treat as "nothing happened".
 */
export async function txOutcome(
  config: Config,
  hash: Hash,
): Promise<"success" | "reverted" | "unknown"> {
  try {
    await waitForTransactionReceipt(config, { hash })
    return "success"
  } catch {
    try {
      return (await getTransactionReceipt(config, { hash })).status
    } catch {
      return "unknown"
    }
  }
}

export async function requireSuccess(config: Config, hash: Hash) {
  const outcome = await txOutcome(config, hash)
  if (outcome === "reverted") throw new Error("The transaction failed onchain.")
  if (outcome === "unknown") {
    throw new Error("Couldn’t confirm the transaction. Check your wallet before trying again.")
  }
}

export async function approveHouse(
  config: Config,
  { owner, contract, house }: { owner: Address; contract: Address; house: Address },
) {
  const approved = await readContract(config, {
    address: contract,
    abi: erc721Abi,
    functionName: "isApprovedForAll",
    args: [owner, house],
  })
  if (approved) return
  await requireSuccess(
    config,
    await writeContract(config, {
      address: contract,
      abi: erc721Abi,
      functionName: "setApprovalForAll",
      args: [house, true],
    }),
  )
}

/** List ERC-721 works from one collection on shared terms, with no expiry. */
export async function createAuctions(
  config: Config,
  a: {
    house: Address
    version: 1 | 2
    contract: Address
    tokenIds: string[]
    reserveWei: bigint
    durationSec: bigint
    onSent?: (hash: Hash) => void
  },
): Promise<Hash> {
  const terms = [a.contract, a.tokenIds.map(BigInt), a.reserveWei, a.durationSec] as const
  const hash =
    a.version === 2
      ? await writeContract(config, {
          address: a.house,
          abi: sovereignAuctionHouseV2Abi,
          functionName: "bulkCreateAuctions",
          args: [...terms, 0n],
        })
      : await writeContract(config, {
          address: a.house,
          abi: sovereignAuctionHouseAbi,
          functionName: "bulkCreateAuctions",
          args: terms,
        })
  a.onSent?.(hash)
  await requireSuccess(config, hash)
  return hash
}
