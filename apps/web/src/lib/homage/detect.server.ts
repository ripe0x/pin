import "server-only"
import { ifDeclined } from "@pin/token-metadata/contract-error"
import {createPublicClient, http, type Address} from "viem"
import {mainnet, sepolia} from "viem/chains"
import {homageMinterFor} from "./registry"
import {homageMinterAbi} from "./contracts"
import {getMainnetTransport} from "../alchemy-rpc"
import {pgCache} from "../pg-cache"

// Fork-aware server client (mirrors collection-onchain.ts getClient). Always the
// mainnet chain object so viem resolves the canonical Multicall3; in fork mode the
// transport points at Anvil (which forks mainnet).
const FORK_MODE = process.env.NEXT_PUBLIC_USE_LOCAL_RPC === "1"
// Opt-in sepolia instance (mirrors mint-collections.ts' MINT_CHAIN_ID split).
const USE_SEPOLIA = process.env.NEXT_PUBLIC_USE_SEPOLIA === "1"
const SEPOLIA_RPC_URL =
  process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com"

function getClient() {
  if (FORK_MODE) {
    const url = process.env.NEXT_PUBLIC_ANVIL_RPC_URL || "http://127.0.0.1:8545"
    return createPublicClient({chain: mainnet, transport: http(url)})
  }
  if (USE_SEPOLIA) return createPublicClient({chain: sepolia, transport: http(SEPOLIA_RPC_URL)})
  return createPublicClient({chain: mainnet, transport: getMainnetTransport()})
}

/**
 * If `collection` is a registered homage collection whose registered HomageMinter
 * actually back-references it on-chain, return that minter address; otherwise null.
 *
 * The registry is the curated allowlist; the on-chain `minter.collection()` check
 * is the safety interlock, so a stale/misconfigured env can only fail closed (no
 * homage UI) — never surface a mint against the wrong contract.
 */
export async function detectHomageMinter(collection: Address, chainId: number): Promise<Address | null> {
  const minter = homageMinterFor(collection, chainId)
  if (!minter) return null
  // 1 hour TTL: the backref a HomageMinter reports for its collection is set at
  // deploy time and never changes, so the cached result stays correct for the
  // minter's lifetime. pgCache bypasses itself in fork mode (see pg-cache.ts).
  return pgCache(`sc-homage-detect:${collection.toLowerCase()}:${minter.toLowerCase()}`, 3600, async () => {
    // Not a HomageMinter when there is no collection() getter.
    const backref = await getClient().readContract({
      address: minter,
      abi: homageMinterAbi,
      functionName: "collection",
    }).catch(ifDeclined(null)) as Address | null
    return backref?.toLowerCase() === collection.toLowerCase() ? minter : null
  // A failed read hides the mint for this request, not for the hour.
  }).catch(() => null)
}
