import { ipfsToHttp } from "@pin/shared"
import { inlineMediaUrl } from "./inline-media-url"

export const PLACEHOLDER = "https://placehold.co/1200x1500/F2F2F2/999999?text=Artwork"

/**
 * Display URLs for one token's artwork.
 *
 * Onchain works carry their media inline. Large inline images and every
 * inline HTML program are served by URL from the token_metadata row that
 * resolveTokenMetadataDirect writes through to, so a page never ships them in
 * its HTML, and a program loads only when the visitor presses Play.
 */
export function workMedia(
  contract: string,
  tokenId: string,
  meta: { image?: string | null; animation_url?: string | null } | null | undefined,
) {
  const ref = `${contract.toLowerCase()}/${tokenId}`
  const inlineImage = meta?.image?.startsWith("data:") ? inlineMediaUrl(contract.toLowerCase(), tokenId, meta.image) : null
  const programUrl = /^data:text\/html[;,]/i.test(meta?.animation_url ?? "")
    ? `/api/artwork-program/${ref}`
    : null
  const imageUrl = meta?.image
    ? inlineImage && meta.image.length > 32_768
      ? inlineImage
      : ipfsToHttp(meta.image)
    : PLACEHOLDER
  const animationUrl = meta?.animation_url && !programUrl ? ipfsToHttp(meta.animation_url) : null
  const artworkSourceUrl = programUrl
    ?? (meta?.animation_url ? ipfsToHttp(meta.animation_url) : null)
    ?? inlineImage
    ?? (meta?.image ? ipfsToHttp(meta.image) : null)
  return { imageUrl, animationUrl, programUrl, artworkSourceUrl }
}
