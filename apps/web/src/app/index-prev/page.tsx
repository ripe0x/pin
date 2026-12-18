import { Suspense } from "react"
import type { Metadata } from "next"
import { unstable_cache } from "next/cache"
import { formatEther } from "viem"
import {
  getPlatformStats,
  IndexerUnavailable,
} from "@/lib/indexer-queries"
import { ActivityFeed } from "@/components/home/v2/ActivityFeed"

export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

/**
 * Previous landing page: a reverse-chronological stream of sovereign actions
 * (deploy, list, mint, settle), with the artist as the subject of every row.
 * No platform-style work grid. Kept reachable at `/index-prev`; the
 * discovery-led landing at `/` is the current default.
 */
export default function HomePage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-8 space-y-12">
      <header className="space-y-3 pt-2">
        <h1 className="text-2xl md:text-[28px] font-semibold tracking-tight leading-tight max-w-xl">
          Independent artists running their own auctions, contracts, and
          sites on Ethereum.
        </h1>
        <Suspense fallback={null}>
          <CountersInline />
        </Suspense>
      </header>

      <section>
        <Suspense
          fallback={
            <p className="font-mono text-xs text-gray-400 italic py-12 text-center">
              loading activity…
            </p>
          }
        >
          <ActivityFeed />
        </Suspense>
      </section>
    </div>
  )
}

function formatEth(wei: bigint): string {
  const eth = Number(formatEther(wei))
  if (eth >= 100) return Math.round(eth).toString()
  if (eth >= 1) return stripTrailingZeros(eth.toFixed(2))
  if (eth >= 0.01) return stripTrailingZeros(eth.toFixed(3))
  return stripTrailingZeros(eth.toFixed(4))
}

function stripTrailingZeros(s: string): string {
  if (!s.includes(".")) return s
  return s.replace(/\.?0+$/, "")
}

// Counters are fed by the same Ponder tables the activity feed reads,
// so stale-by-30s mirrors the feed's freshness contract. Caching here
// also takes one Postgres aggregation query out of every home-page hit.
//
// `unstable_cache` JSON-encodes its values internally and throws on
// raw bigints, so we cache the wei amount as a decimal string and
// re-hydrate on read.
// Throw on null instead of caching it: a single timeout would
// otherwise hide the counters for the full 30s revalidate window.
const getCachedPlatformStats = unstable_cache(
  async (): Promise<{
    housesDeployed: number
    collectionsDeployed: number
    netProceedsWeiStr: string
  }> => {
    const stats = await getPlatformStats()
    if (!stats) throw new IndexerUnavailable()
    return {
      housesDeployed: stats.housesDeployed,
      collectionsDeployed: stats.collectionsDeployed,
      netProceedsWeiStr: stats.netProceedsWei.toString(),
    }
  },
  ["platform-stats-v3"],
  { revalidate: 30, tags: ["activity-feed"] },
)

async function CountersInline() {
  let cached: {
    housesDeployed: number
    collectionsDeployed: number
    netProceedsWeiStr: string
  }
  try {
    cached = await getCachedPlatformStats()
  } catch {
    return null
  }
  const stats = {
    housesDeployed: cached.housesDeployed,
    collectionsDeployed: cached.collectionsDeployed,
    netProceedsWei: BigInt(cached.netProceedsWeiStr),
  }

  const clauses: string[] = []
  if (stats.housesDeployed >= 1) {
    clauses.push(
      `${stats.housesDeployed} ${stats.housesDeployed === 1 ? "house" : "houses"} deployed`,
    )
  }
  if (stats.collectionsDeployed >= 1) {
    clauses.push(
      `${stats.collectionsDeployed} ${stats.collectionsDeployed === 1 ? "collection" : "collections"} deployed`,
    )
  }
  if (stats.netProceedsWei > 0n) {
    clauses.push(`${formatEth(stats.netProceedsWei)} ETH in auction seller and mint proceeds after referrals`)
  }
  if (clauses.length === 0) return null
  // Auction-scoped on purpose: Surface mints through a hosted interface
  // carry a referral share, so the blanket claim is no longer accurate.
  clauses.push("zero platform fees on auctions")

  return (
    <ul className="font-mono text-xs text-gray-500 flex flex-col gap-y-0.5 sm:flex-row sm:flex-wrap sm:gap-x-2">
      {clauses.map((c, i) => (
        <li key={c} className="flex items-baseline gap-x-2">
          {i > 0 && (
            <span aria-hidden="true" className="hidden sm:inline">·</span>
          )}
          <span>{c}</span>
        </li>
      ))}
    </ul>
  )
}
