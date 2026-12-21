// Only describe the recorded location. A URI doesn't prove a file is available.
export function fileSource(uri: string | null): string {
  if (!uri) return "Unknown"
  if (/^data:/i.test(uri)) return "Inline"
  if (/^ipfs:/i.test(uri)) return "IPFS"
  if (/^ar:/i.test(uri)) return "Arweave"
  try {
    const url = new URL(uri)
    if (/^https?:$/.test(url.protocol)) return url.hostname || "Unknown"
  } catch {}
  return "Unknown"
}

export function sourcesFor(metadata?: {
  metadata: string | null
  image: string | null
  animation: string | null
}) {
  const files = [{ label: "Metadata", source: fileSource(metadata?.metadata ?? null) }]
  if (metadata?.image || !metadata?.animation)
    files.push({ label: "Image", source: fileSource(metadata?.image ?? null) })
  if (metadata?.animation)
    files.push({ label: "Animation", source: fileSource(metadata.animation) })
  return files
}

// An indexed mint may appear in the shared-contract feed and the worker.
export function uniqueWorks<T extends { contract: string; tokenId: string }>(items: T[]) {
  const seen = new Set<string>()
  return items.filter(item => {
    const key = item.contract.toLowerCase() + ":" + item.tokenId
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
