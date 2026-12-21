import { extractBareCid } from "@pin/shared"
import type { DiscoveredToken } from "@/lib/onchain-discovery"
import type { PinStatus } from "@/lib/pinning"

// Pinning providers act on a root CID even when a work links to a path
// inside that directory. Keep each role visible but send each root once.
export function filesFor(token: Pick<DiscoveredToken, "metadataCid" | "metadata" | "mediaCid">) {
  const metadata = token.metadataCid ? extractBareCid("ipfs://" + token.metadataCid) : null
  const image = extractBareCid(token.metadata?.image ?? null) ??
    (token.mediaCid ? extractBareCid("ipfs://" + token.mediaCid) : null)
  const animation = token.metadata?.animation_url
  const files = [
    { role: "Metadata", cid: metadata },
    { role: "Image", cid: image },
  ]
  if (animation) files.push({ role: "Animation", cid: extractBareCid(animation) })
  return files
}

export function pinCounts(cids: string[], statuses: Map<string, PinStatus>) {
  const counts = { pinned: 0, queued: 0, pinning: 0, unknown: 0, failed: 0 }
  for (const cid of cids) counts[statuses.get(cid) ?? "unknown"]++
  return counts
}
