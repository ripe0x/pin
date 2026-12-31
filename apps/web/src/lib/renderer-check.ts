import {
  decodeFunctionResult,
  encodeFunctionData,
  parseAbi,
  toFunctionSelector,
  type Address,
  type Hex,
} from "viem"
import { decodePreviewURI, type PreviewDecodeResult } from "./collection-preview.ts"

/** The reads the check needs, so tests can supply plain functions. */
export type RendererReader = {
  getCode: (address: Address) => Promise<Hex | undefined>
  getStorage: (address: Address, slot: Hex) => Promise<Hex | undefined>
  call: (to: Address, data: Hex) => Promise<Hex | undefined>
}

export type RendererCheck =
  | { status: "no-contract" }
  | { status: "not-renderer" }
  /** A renderer, but it can't draw until the collection exists. */
  | { status: "no-preview" }
  | { status: "preview"; preview: Exclude<PreviewDecodeResult, { kind: "unsupported" }> }

const abi = parseAbi([
  "function tokenURI(address collection, uint256 tokenId) view returns (string)",
  "function previewURI(address collection, uint256 tokenId, bytes32 seed) view returns (string)",
])
const TOKEN_URI_SELECTOR = toFunctionSelector("tokenURI(address,uint256)").slice(2)

/** The artist's collection doesn't exist yet, so render against a live one
 *  with a minted token 1. Renderers that need setup for their own collection
 *  revert here, which is why a failed call alone never rejects a contract. */
const SAMPLE_COLLECTION: Address = "0xb741055bd0467a5831b8b5f7df376cda93a76af1"
const SAMPLE_SEED: Hex = `0x${"5e".repeat(32)}`

const EIP1967_IMPLEMENTATION: Hex =
  "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"

async function implementationOf(
  reader: RendererReader,
  address: Address,
  code: Hex,
): Promise<Address | null> {
  const minimal = /^0x363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3/i.exec(code)
  if (minimal) return `0x${minimal[1]}`
  const slot = await reader.getStorage(address, EIP1967_IMPLEMENTATION)
  return slot && BigInt(slot) !== 0n ? `0x${slot.slice(-40)}` : null
}

/** Whether a contract can act as a collection's renderer, with a sample of its
 *  artwork when it can draw one now. Throws when the network can't be read. */
export async function checkRenderer(
  reader: RendererReader,
  address: Address,
): Promise<RendererCheck> {
  const code = await reader.getCode(address)
  if (!code || code === "0x") return { status: "no-contract" }

  const attempts = [
    { functionName: "previewURI", args: [SAMPLE_COLLECTION, 1n, SAMPLE_SEED] },
    { functionName: "tokenURI", args: [SAMPLE_COLLECTION, 1n] },
  ] as const
  for (const attempt of attempts) {
    try {
      const data = await reader.call(address, encodeFunctionData({ abi, ...attempt }))
      if (!data || data === "0x") continue
      const uri = decodeFunctionResult({ abi, functionName: attempt.functionName, data })
      const preview = decodePreviewURI(uri)
      if (preview.kind !== "unsupported") return { status: "preview", preview }
    } catch {
      // Reverted, ran out of gas, or isn't implemented. The code decides.
    }
  }

  const hasTokenUri = (c: Hex | undefined) => !!c && c.toLowerCase().includes(TOKEN_URI_SELECTOR)
  if (hasTokenUri(code)) return { status: "no-preview" }
  const implementation = await implementationOf(reader, address, code)
  if (implementation && hasTokenUri(await reader.getCode(implementation))) {
    return { status: "no-preview" }
  }
  return { status: "not-renderer" }
}
