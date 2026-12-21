/**
 * `unstable_cache` wrappers for the two phases of artist discovery.
 *
 * Both layers use a 24h TTL — long enough to absorb repeat traffic, short
 * enough that fresh work shows up "by the next day" without intervention.
 * For artists who want their new mint to appear immediately, hit the manual
 * authenticated `POST /api/revalidate` endpoint after minting (the tags
 * below are what that endpoint targets).
 *
 * Cache key shape:
 *  - refs: `["artist-token-refs", "vN", artistAddress]` — one entry per
 *    artist (the function arg becomes part of the cache key).
 *  - enriched page: derived from the array of refs passed in. Refs are plain
 *    JSON objects (no bigint), so they hash deterministically; revisiting
 *    page N for the same artist hits the cache.
 */
import { uniqueWorks } from "./work-sources"
import { unstable_cache } from "next/cache"
import {
  discoverArtistTokenRefs,
  enrichTokens,
  filterOutBurnedRefs,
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
 *
 * The caller (`getArtistGalleryPage`) catches and renders an empty page.
 * Visual outcome on the failure render is the same as today; the
 * improvement is that the next visitor's render isn't pre-poisoned.
 */
export class EnrichmentEmpty extends Error {
  constructor() {
    super("enrichment returned no usable tokens")
    this.name = "EnrichmentEmpty"
  }
}

// Bump the version suffix to invalidate every existing cache entry on the
// next deploy. Use this when you change discovery logic OR when an artist
// has already minted and the existing pre-tag cache entries can't be
// flushed via revalidateTag (which only matches entries written with the
// new tag).
export const getCachedTokenRefs = unstable_cache(
  async (artistAddress: string): Promise<TokenRef[]> =>
    filterOutBurnedRefs(uniqueWorks(await discoverArtistTokenRefs(artistAddress))),
  // v8: count a mint only once across overlapping sources.
  // v7: drop burned/nonexistent tokens from refs so they leave both the
  // gallery and the "N indexed works" count.
  // v6: seed-backed discovery for unadmitted artists (FND shared mints +
  // on-demand collection enumeration) — clears every cached empty-refs
  // entry written while those artists had no indexed rows.
  ["artist-token-refs", "v8"],
  { revalidate: 86_400, tags: ["artist-refs"] },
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
    ? `/api/media/token/${token.contract.toLowerCase()}/${token.tokenId}`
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
  ["artist-enriched-page", "v7"],
  { revalidate: 86_400, tags: ["artist-enriched"] },
)
