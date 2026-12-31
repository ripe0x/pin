import { Artwork } from "@/components/media/Artwork"
import { TokenCard } from "@/components/TokenCard"
import { getSiblingWorks } from "@/lib/contract-tokens"
import { within } from "@/lib/db"

export async function MoreFromContractSection({ contract, creator, creatorDisplay, excludeTokenId }: {
  contract: string
  creator: string
  creatorDisplay: string
  excludeTokenId: string
}) {
  // Optional and below the artwork: leave it out if it cannot load promptly.
  const works = await within(getSiblingWorks(contract, creator, { excludeTokenId, limit: 6 }), 4_000).catch(() => [])
  if (!works.length) return null
  return (
    <section className="border-t border-[var(--rule)] px-[var(--pad)] py-[var(--block)]">
      <h2 className="mb-6 text-[clamp(1.6rem,2.4vw,2.6rem)] leading-tight tracking-[-.04em] [font-family:var(--serif)]">
        More from {creatorDisplay}
      </h2>
      <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {works.map((work) => (
          <li key={work.tokenId}>
            <TokenCard href={`/${work.contract}/${work.tokenId}`} title={work.title}>
              <div className="relative aspect-square overflow-hidden bg-gray-100">
                <Artwork media={work.media} alt="" />
              </div>
            </TokenCard>
          </li>
        ))}
      </ul>
    </section>
  )
}
