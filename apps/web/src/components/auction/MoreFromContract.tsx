import type { DiscoveredToken } from "@/lib/onchain-discovery"
import { TokenCard } from "@/components/TokenCard"
import { getCachedEnrichedPage } from "@/lib/artist-cache"
import { getTokensByContractAndCreator } from "@/lib/contract-tokens"
import { Artwork } from "@/components/media/Artwork"
import { chooseDisplayMedia } from "@/lib/display-media"

type Props = {
  tokens: DiscoveredToken[]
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

  const tokens = await getCachedEnrichedPage(refs)
  return <MoreFromContract tokens={tokens} creatorDisplay={creatorDisplay} />
}

function MoreFromContract({ tokens, creatorDisplay }: Props) {
  if (!tokens.length) return null
  const heading = creatorDisplay
    ? `More from ${creatorDisplay}`
    : "More from this contract"

  return (
    <section className="border-t border-gray-200 px-6 py-10 lg:px-12 lg:py-14">
      <h2 className="text-[10px] font-mono font-medium uppercase tracking-wider text-gray-400 mb-6">
        {heading}
      </h2>
      <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {tokens.map((token) => {
          const title = token.metadata?.name ?? `#${token.tokenId}`
          const href = `/${token.contract}/${token.tokenId}`
          return (
            <li key={`${token.contract}:${token.tokenId}`}>
              <TokenCard
                href={href}
                title={title}
              >
                <div className="relative aspect-square overflow-hidden bg-gray-100">
                  {token.mediaHttpUrl ? (
                    <Artwork
                      media={chooseDisplayMedia(
                        { imageUrl: token.mediaHttpUrl, animationUrl: null },
                        undefined,
                        { contract: token.contract, tokenId: token.tokenId },
                      )}
                      alt={title}
                    />
                  ) : null}
                </div>
              </TokenCard>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
