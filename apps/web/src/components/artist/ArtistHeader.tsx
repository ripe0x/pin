import type { getArtistProfile } from "@/lib/artist-queries"
import { ArtistAvatar } from "@/components/ArtistAvatar"
import { CopyAddressButton } from "@/components/CopyAddressButton"

export function ArtistHeader({ identity, totalWorks, house }: {
  identity: Awaited<ReturnType<typeof getArtistProfile>>
  totalWorks: number
  house?: string | null
}) {
  const { address, ensName, displayName, avatarUrl, bio, website } = identity
  return (
    <header className="flex items-start gap-4">
      <ArtistAvatar address={address} src={avatarUrl} className="h-14 w-14 sm:h-16 sm:w-16 shrink-0 rounded-full" />
      <div className="min-w-0">
        <h1 className="text-3xl sm:text-5xl break-words"><bdi>{displayName}</bdi></h1>
        {bio && <p className="mt-3 max-w-prose whitespace-pre-line break-words" dir="auto">{bio}</p>}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm mt-3">
          {website && (
            <a className="break-all underline underline-offset-4" href={website} target="_blank" rel="noreferrer">
              {new URL(website).hostname} ↗
            </a>
          )}
          <span className="inline-flex items-center gap-2">
            <a href={`https://evm.now/address/${address}`} target="_blank" rel="noreferrer">
              {ensName ? `${address.slice(0, 6)}…${address.slice(-4)}` : "Artist wallet ↗"}
            </a>
            <CopyAddressButton address={address} />
          </span>
          {house && (
            <a href={`https://evm.now/address/${house}`} target="_blank" rel="noreferrer">Auction house ↗</a>
          )}
          <span>{totalWorks.toLocaleString("en-US")} indexed {totalWorks === 1 ? "work" : "works"}</span>
        </div>
      </div>
    </header>
  )
}
