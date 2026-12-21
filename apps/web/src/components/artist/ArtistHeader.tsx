import type { ArtistIdentity } from "@/lib/artist-queries"
import { ArtistAvatar } from "@/components/ArtistAvatar"
import { CopyAddressButton } from "@/components/CopyAddressButton"

export function ArtistHeader({
  identity,
  featured,
  totalWorks,
}: {
  identity: ArtistIdentity
  featured: boolean
  totalWorks: number
}) {
  return (
    <div className="flex items-center gap-4">
      {!featured && (
        <ArtistAvatar address={identity.address} src={identity.avatarUrl} className="h-16 w-16 shrink-0 rounded-full" />
      )}
      <div className="min-w-0">
        {featured ? (
          <h2 className="text-3xl">All works ({totalWorks})</h2>
        ) : (
          <h1 className="text-4xl sm:text-5xl break-words">{identity.displayName}</h1>
        )}
        <div className="flex flex-wrap items-center gap-2 text-sm mt-2">
          <a href={`https://evm.now/address/${identity.address}`} target="_blank" rel="noreferrer">
            {featured || identity.ensName
              ? `${identity.address.slice(0, 6)}…${identity.address.slice(-4)}`
              : "Artist wallet ↗"}
          </a>
          <CopyAddressButton address={identity.address} />
          {!featured && <span>{totalWorks} indexed {totalWorks === 1 ? "work" : "works"}</span>}
        </div>
      </div>
    </div>
  )
}
