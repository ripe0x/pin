import { ToolPage } from "@/components/artist-page/ToolPage"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getArtistIdentity, resolveEnsAddress } from "@/lib/artist-queries"
import { getIndexerFreshness } from "@/lib/indexer-health"
import { isFreshnessStale } from "@/lib/indexer-freshness-status"
import { formatRelativeTime } from "@/lib/format-eth"
import { ArtistAvatar } from "@/components/ArtistAvatar"
import { CopyAddressButton } from "@/components/CopyAddressButton"
import { ArtistLinks, StudioAccess } from "@/components/studio/StudioAccess"

type Params = Promise<{ address: string }>

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/

async function resolveParam(raw: string): Promise<string | null> {
  const decoded = decodeURIComponent(raw)
  if (ADDRESS_RE.test(decoded)) return decoded
  const resolved = await resolveEnsAddress(decoded)
  return resolved ?? null
}

export const metadata: Metadata = {
  title: "Studio",
  robots: { index: false, follow: false },
}

export default async function StudioLayout({
  params,
  children,
}: {
  params: Params
  children: React.ReactNode
}) {
  const { address: raw } = await params
  const decoded = decodeURIComponent(raw)
  const address = await resolveParam(raw)

  if (!address) {
    return (
      <div className="pnd-tools pnd-tool-page text-center">
        <h1 className="pnd-tool-heading">Not Found</h1>
        <p className="text-gray-500 mt-2">
          Could not resolve &ldquo;{decoded}&rdquo; to an Ethereum address.
        </p>
      </div>
    )
  }

  // ENS slugs and checksummed paths normalize to the canonical
  // lowercase 0x URL, same as /artist and /catalog.
  if (decoded !== address.toLowerCase()) {
    redirect(`/studio/${address.toLowerCase()}`)
  }

  const raceTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | null> =>
    Promise.race([p, new Promise<null>((r) => setTimeout(r, ms))])

  const [identity, freshness] = await Promise.all([
    raceTimeout(getArtistIdentity(address), 4000).catch(() => null),
    raceTimeout(getIndexerFreshness(), 2000).catch(() => null),
  ])
  const displayName = identity?.displayName ?? `${address.slice(0, 6)}…${address.slice(-4)}`
  const avatarUrl = identity?.avatarUrl ?? null
  const isStale = freshness ? isFreshnessStale(freshness.ageSeconds) : false

  return (
    <ToolPage width="workspace">
      {isStale && freshness && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Indexed data is stale (last update{" "}
          {formatRelativeTime(freshness.latestBlockTime)}).
        </div>
      )}
      <header className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0 max-w-full">
          <ArtistAvatar address={address} src={avatarUrl} className="h-14 w-14 sm:h-20 sm:w-20 shrink-0 rounded-full" />
          <div className="min-w-0 space-y-0.5">
            <p className="pnd-tool-label">
              Studio
            </p>
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="pnd-tool-title min-w-0">
                {displayName}
              </h1>
              <CopyAddressButton address={address} />
            </div>
          </div>
        </div>
        <ArtistLinks address={address} />
      </header>
      <StudioAccess address={address} displayName={displayName}>
        {children}
      </StudioAccess>
    </ToolPage>
  )
}
