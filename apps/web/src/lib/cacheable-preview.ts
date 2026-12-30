// The gallery and metadata API both render the image field. An animation
// alone can't supply a still, and a fallback title can outlive a later fill.
export function hasCacheablePreview(
  tokenId: string,
  meta?: { name?: string | null; image?: string | null } | null,
): boolean {
  const name = meta?.name?.trim()
  return !!name && name !== `#${tokenId}` && name !== `Token #${tokenId}` && !!meta?.image?.trim()
}
