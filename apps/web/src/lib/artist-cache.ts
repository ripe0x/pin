import { cache } from "react"
import { inlineMediaUrl } from "./inline-media-url"
import { uniqueWorks } from "./work-sources"
import { unstable_cache } from "next/cache"
import {
  discoverArtistTokenRefs,
  enrichTokens,
  type TokenRef,
  type DiscoveredToken,
} from "./onchain-discovery"

/**
 * Thrown by `getCachedEnrichedPage` when enrichment returns zero usable
 * tokens for a non-empty input. Mirrors the `IndexerUnavailable` pattern
 * from `indexer-queries.ts` and the activity-feed fix in #32: throwing
 * (instead of returning `[]`) keeps `unstable_cache` from persisting the
 * failure, so the next render retries fresh instead of serving a poisoned
 * empty array for the full 24h TTL.
 */
class EnrichmentEmpty extends Error {
  constructor() {
    super("enrichment returned no usable tokens")
    this.name = "EnrichmentEmpty"
  }
}

// Share one current inventory across metadata, gallery and auctions. Only
// expensive enrichment and supplemental scans persist between requests.
export const getCachedTokenRefs = cache(async (artistAddress: string) =>
  uniqueWorks(await discoverArtistTokenRefs(artistAddress)),
)

// Next's data cache refuses entries over 2 MB, and a refused entry is
// re-enriched on every request. Onchain works carry their media inline,
// so large inline images become links to /api/media/token (served from the
// token_metadata row enrichment reads or writes through to), and large
// inline programs are dropped: no reader of these cached tokens plays them.
const INLINE_LIMIT = 32_768

function compactInlineMedia(token: DiscoveredToken): DiscoveredToken {
  const meta = token.metadata
  if (!meta) return token
  const big = (uri: string | null | undefined) =>
    !!uri && uri.startsWith("data:") && uri.length > INLINE_LIMIT
  if (!big(meta.image) && !big(meta.animation_url)) return token
  const image = big(meta.image)
    ? inlineMediaUrl(token.contract.toLowerCase(), token.tokenId, meta.image!)
    : meta.image
  return {
    ...token,
    metadata: { ...meta, image, animation_url: big(meta.animation_url) ? null : meta.animation_url },
    mediaHttpUrl: big(meta.image) ? image : token.mediaHttpUrl,
  }
}

export const getCachedEnrichedPage = unstable_cache(
  async (refs: TokenRef[]): Promise<DiscoveredToken[]> => {
    const enriched = (await enrichTokens(refs)).map(compactInlineMedia)
    // Don't poison the 24h cache with an empty result when there were
    // refs to enrich — that's the symptom of a transient RPC/IPFS
    // hiccup during cold fill (multicall timeout + metadata gateway
    // miss), not a real "this artist has no tokens" signal. We hit
    // this in production: an artist with 24 Manifold tokens cached as
    // `[]` and stayed empty for 24h until someone hit /api/revalidate.
    // Bumping the cache key (v5→v6) below clears existing poisoned
    // entries on deploy.
    if (refs.length > 0 && enriched.length === 0) {
      throw new EnrichmentEmpty()
    }
    return enriched
  },
  // v7: enrichTokens now courtesy-resolves missing metadata (unclaimed
  // artists' seed works rendered as bare "NFT #id" placeholders and the
  // placeholder pages were cached for 24h — bump clears them on deploy).
  // v8: large inline bitmaps now carry the marker that lets grids resize them.
  ["artist-enriched-page", "v8"],
  { revalidate: 86_400, tags: ["artist-enriched"] },
)
