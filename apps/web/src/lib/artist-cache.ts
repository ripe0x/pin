import { cache } from "react"
import { hasCacheablePreview } from "./cacheable-preview"
import { finishDatabaseWork } from "./db"
import { inlineMediaUrl } from "./inline-media-url"
import { uniqueWorks } from "./work-sources"
import { unstable_cache } from "next/cache"
import {
  discoverArtistTokenRefs,
  enrichTokens,
  type TokenRef,
  type DiscoveredToken,
} from "./onchain-discovery"

// A partial page can still render this request. Reject the cache fill so a
// failed refresh preserves the previous page and a cold miss can retry.
// Keep the payload out of Next's revalidation error logs.
class IncompletePage extends Error {
  #tokens: DiscoveredToken[]
  constructor(tokens: DiscoveredToken[]) {
    super("artist metadata incomplete")
    this.#tokens = tokens
  }

  get tokens() { return this.#tokens }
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

const completePage = unstable_cache(
  async (refs: TokenRef[]): Promise<DiscoveredToken[]> => {
    const tokens = await finishDatabaseWork(enrichTokens(refs))
    if (refs.length && !tokens.length) throw new Error("artist enrichment unavailable")
    const compact = tokens.map(compactInlineMedia)
    if (compact.some(t => !hasCacheablePreview(t.tokenId, t.metadata))) {
      throw new IncompletePage(compact)
    }
    return compact
  },
  ["artist-enriched-page", "v9"],
  { revalidate: 86_400, tags: ["artist-enriched"] },
)

export async function getCachedEnrichedPage(refs: TokenRef[]) {
  try {
    return await completePage(refs)
  } catch (error) {
    if (error instanceof IncompletePage) return error.tokens
    throw error
  }
}
