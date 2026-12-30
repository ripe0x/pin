import type { DiscoveredToken } from "@/lib/onchain-discovery"
import { TokenCard } from "@/components/TokenCard"
import { getCachedEnrichedPage } from "@/lib/artist-cache"
import { getTokensByContractAndCreator } from "@/lib/contract-tokens"
import { Artwork } from "@/components/media/Artwork"
import { chooseDisplayMedia, getDisplayMedia, type DisplayMedia } from "@/lib/display-media"

type Props = {
  tokens: DiscoveredToken[]
  /** Stored previews by `contract:tokenId`; enrichment is the fallback. */
  media: Map<string, DisplayMedia>
  /** Display name for the heading. Falls back to truncated address. */
  creatorDisplay?: string
}

type SectionProps = {
  contract: string
  creator: string
  creatorDisplay?: string
  excludeTokenId: string
}

export async function MoreFromContractSection({
  contract,
  creator,
  creatorDisplay,
  excludeTokenId,
}: SectionProps) {
  if (!creator) return null

  const refs = await getTokensByContractAndCreator(contract, creator, {
    excludeTokenId,
    limit: 6,
  })
  if (refs.length === 0) return null

  const [tokens, media] = await Promise.all([getCachedEnrichedPage(refs), getDisplayMedia(refs)])
  return <MoreFromContract tokens={tokens} media={media} creatorDisplay={creatorDisplay} />
}

function MoreFromContract({ tokens, media, creatorDisplay }: Props) {
  if (!tokens.length) return null
  const heading = creatorDisplay
    ? `More from ${creatorDisplay}`
    : "More from this contract"

  return (
    <section className="border-t border-[var(--rule)] px-[var(--pad)] py-[var(--block)]">
      <h2 className="mb-6 text-[clamp(1.6rem,2.4vw,2.6rem)] leading-tight tracking-[-.04em] [font-family:var(--serif)]">
        {heading}
      </h2>
      <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {tokens.map((token) => {
          const title = token.metadata?.name ?? `#${token.tokenId}`
          const stored = media.get(`${token.contract.toLowerCase()}:${token.tokenId}`)
          const href = `/${token.contract}/${token.tokenId}`
          return (
            <li key={`${token.contract}:${token.tokenId}`}>
              <TokenCard
                href={href}
                title={title}
              >
                <div className="relative aspect-square overflow-hidden bg-gray-100">
                  <Artwork
                    media={stored && stored.kind !== "none" ? stored : chooseDisplayMedia(
                      { imageUrl: token.mediaHttpUrl ?? null, animationUrl: null },
                      undefined,
                      { contract: token.contract, tokenId: token.tokenId },
                    )}
                    alt=""
                  />
                </div>
              </TokenCard>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
