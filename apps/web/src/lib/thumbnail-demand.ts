export const thumbnailBatchSize = 24

export function parseThumbnailRequests(data: unknown) {
  if (!Array.isArray(data) || !data.length || data.length > thumbnailBatchSize) return null
  const refs: { contract: string; tokenId: string }[] = []
  for (const id of new Set(data)) {
    if (typeof id !== "string" || !/^0x[a-f0-9]{40}:(0|[1-9]\d{0,77})$/.test(id)) return null
    const [contract, tokenId] = id.split(":")
    refs.push({ contract, tokenId })
  }
  return refs
}
