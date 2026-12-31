/**
 * Artist portfolio data layer.
 *
 * Fetches all artist data from on-chain sources via RPC — no indexer dependency.
 * Used by both the artist micro-site page and the preserve flow.
 */
import { cache } from "react"
import { withTimeout } from "./indexer-queries"
import { profileWebsite } from "./artist-page"
import { unstable_cache } from "next/cache"
import { createPublicClient, type Address } from "viem"
import { mainnet } from "viem/chains"
import { normalize } from "viem/ens"
import { pgCache } from "./pg-cache"
import { loggingFallbackTransport } from "./rpc-log"
import { nftMarketAbi } from "@pin/abi"
import { NFT_MARKET, MAINNET_CHAIN_ID } from "@pin/addresses"
import type { DiscoveredToken } from "./onchain-discovery"
import { within } from "./db"
import { display } from "./display-store"
import { withSingleFlight } from "./single-flight"
import {
  readAddressByEnsName,
  readEnsIdentities,
  readEnsIdentity,
  writeEnsIdentity,
} from "./ens-identity-store"
import {
  getCachedTokenRefs,
  getCachedEnrichedPage,
} from "./artist-cache"
import {
  getArtistSovereignAuctionMap,
  getArtistFndAuctionMap,
  type SovereignAuctionLite,
} from "./auctions"
import { getMuriUriCounts } from "./reads"
import { getMediaDeliveries, type MediaDelivery } from "./media-delivery"
import { ipfsToHttp } from "@pin/shared"

// Module-level singleton used for ENS lookups + a multicall in
// `enrichWithBuyPrices`. Route is unattributed (passed as undefined)
// because this client is shared across many call paths; if a specific
// fanout becomes a hot spot in `rpc_events`, refactor that call site
// to use its own per-route client.
const client = createPublicClient({
  chain: mainnet,
  transport: loggingFallbackTransport(undefined),
})

/**
 * Resolve an ENS name to an Ethereum address.
 *
 * Read path is the persistent `ens_identities` table first — every
 * reverse-resolved row `(address, ens_name)` is also a forward index for
 * free, so any name we've ever resolved (for any artist page, activity-
 * feed enrichment, /delist preview, etc.) serves out of pg with zero
 * RPC. Misses fall through to a live `getEnsAddress` call; on success we
 * persist the row so the next forward + reverse hit both stay warm.
 *
 * Returns null if the name doesn't resolve.
 */
export async function resolveEnsAddress(
  ensName: string,
): Promise<Address | null> {
  const indexed = await readAddressByEnsName(ensName)
  if (indexed) return indexed as Address
  try {
    const address = await client.getEnsAddress({ name: normalize(ensName) })
    if (address) {
      // Persist forward → reverse mirror. Avatar resolution is
      // deferred to the next `getArtistIdentity` call for this
      // address; we store null here rather than make a second RPC
      // round-trip on every forward lookup.
      await writeEnsIdentity(address, { ensName, avatarUrl: null })
    }
    return address ?? null
  } catch {
    return null
  }
}

/**
 * Read the `url` text record from the artist's ENS name. Returns null if the
 * artist has no ENS name or no `url` record set.
 *
 * Cached for 24h. Unlike ENS name/avatar (which get the permanent
 * `ens_identities` table treatment because they change rarely), `url` text
 * records DO change with some regularity — artists update their site URL
 * when they move hosting. The TTL strikes the balance between "no RPC on
 * every artist-page view" and "stale within a day."
 */
export async function getEnsUrl(address: Address): Promise<string | null> {
  const lower = address.toLowerCase()
  return pgCache(`ens-url:${lower}`, 60 * 60 * 24, async () => {
    const id = await getArtistIdentity(lower)
    if (!id.ensName) return null
    return client.getEnsText({ name: normalize(id.ensName), key: "url" })
  }, { staleOnError: true }).catch(() => null)
}

export type ArtistIdentity = {
  address: Address
  ensName: string | null
  displayName: string
  avatarUrl: string | null
}

// Public profiles refresh independently of the long-lived directory index.
// Resolve the wallet's primary name even if the first visit found no ENS.
// A failed lookup must never prevent viewing the work.
export const getArtistProfile = cache(async (address: Address) => {
  const profile = await withTimeout(() => pgCache(
    "artist-ens-v1:" + address, 60 * 60 * 6, async () => {
      const primary = await client.getEnsName({ address })
      const ensName = primary ? normalize(primary) : null
      const [avatarUrl, bio, url] = ensName ? await Promise.all([
        client.getEnsAvatar({ name: ensName }).catch(() => null),
        client.getEnsText({ name: ensName, key: "description" }).catch(() => null),
        client.getEnsText({ name: ensName, key: "url" }).catch(() => null),
      ]) : [null, null, null]
      await writeEnsIdentity(address, { ensName, avatarUrl })
      return { ensName, avatarUrl, bio: bio?.trim().slice(0, 1000), website: profileWebsite(url) }
    },
  ), 3500)
  const identity = profile ?? await readEnsIdentity(address)
  return {
    address, displayName: identity?.ensName || truncateAddress(address),
    ensName: identity?.ensName ?? null, avatarUrl: identity?.avatarUrl ?? null,
    bio: profile?.bio || "", website: profile?.website || "",
  }
})

// Resolve names independently of the permanent reverse-lookup index.
// An ENS name can move, and an alias needn't be the wallet's primary.
/** Null means the name has no address. A failed lookup throws, so an outage
 *  is never reported as a missing artist. */
export const resolveArtistName = cache(async (raw: string) => {
  let name: string
  try {
    name = normalize(raw)
  } catch {
    return null
  }
  if (!name.includes(".")) return null
  return pgCache("artist-forward:" + name, 3600, () => client.getEnsAddress({ name }))
})

function truncateAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}

/**
 * Resolve a display name for one address (ENS if set, else truncated 0x…).
 *
 * Throws when the chain cannot be read. Cached per-address for 24h. ENS reverse records change rarely, but every
 * uncached lookup is an `eth_call` to the ENS resolver — so without this we
 * burn a chain read for every (creator, owner, bidder, provenance entry) on
 * every page render. The cache key is the lowercased address.
 *
 * Use `revalidateTag("ens")` to manually flush (e.g. after an ENS update).
 */
export const resolveEnsNameCached = unstable_cache(
  async (lowerAddress: string): Promise<string | null> => {
    // L1 (unstable_cache, in-process) wraps L2 (pgCache, shared Postgres)
    // wraps the actual ENS resolver. Same TTL on both layers — the L2
    // hit rate is what saves cold-start fan-out across Netlify sandboxes.
    return pgCache(`ens:${lowerAddress}`, 60 * 60 * 24, () =>
      client.getEnsName({ address: lowerAddress as Address }),
    )
  },
  ["ens-name"],
  { revalidate: 60 * 60 * 24, tags: ["ens"] },
)

export async function resolveDisplayName(address: string): Promise<string> {
  // Single read path for all display-name lookups: route through the
  // permanently-indexed `ens_identities` table via `getArtistIdentity`. The
  // first sight of an address resolves it live (EFP / ENS RPC) and persists;
  // every subsequent call is a pg point lookup.
  const id = await getArtistIdentity(address)
  return id.displayName
}

/**
 * Display names for many addresses. Every input address gets a value.
 *
 * One stored read covers everyone already known. The rest are looked up
 * together under one short deadline, and a name that arrives late is stored
 * for the next visitor instead of holding this one.
 */
export async function resolveDisplayNames(
  addresses: readonly string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(addresses.filter(Boolean).map((a) => a.toLowerCase()))]
  const names = new Map(unique.map((a) => [a, truncateAddress(a)]))
  const stored = await readEnsIdentities(unique)
  const missing: string[] = []
  for (const address of unique) {
    const identity = stored.get(address)
    if (identity?.ensName) names.set(address, identity.ensName)
    else if (!identity && address !== ZERO_ADDRESS) missing.push(address)
  }
  if (missing.length) {
    await within(Promise.all(missing.slice(0, MAX_LIVE_NAMES).map(async (address) => {
      const { displayName } = await getArtistIdentity(address)
      names.set(address, displayName)
    })), LIVE_NAME_WAIT_MS).catch(() => undefined)
  }
  return new Map(names)
}

const MAX_LIVE_NAMES = 10
const LIVE_NAME_WAIT_MS = 1_200

// ─── Off-RPC ENS via EFP (api.ethfollow.xyz) ───────────────────────────────
//
// The Ethereum Follow Protocol's profile API returns reverse-resolved ENS
// (name + avatar) for an address in a single HTTPS call — same data the
// `getEnsName` + `getEnsAvatar` RPC pair would produce, but with zero RPC
// from our side. We use it as the primary resolver and fall back to the
// RPC path on API failure / timeout, so an outage at api.ethfollow.xyz
// degrades to the previous (slower, RPC-burning) behavior rather than
// breaking identity rendering.
//
// Kill switch: `EFP_DISABLED=1` skips EFP entirely and goes straight to RPC.

const EFP_BASE_URL = "https://api.ethfollow.xyz/api/v1"
const EFP_TIMEOUT_MS = 2_500
const EFP_DISABLED = process.env.EFP_DISABLED === "1"

type EfpEnsRecord = { name: string | null; avatar: string | null }

async function fetchEfpEnsRecord(
  lowerAddress: string,
): Promise<EfpEnsRecord> {
  const res = await fetch(
    `${EFP_BASE_URL}/users/${lowerAddress}/ens`,
    { signal: AbortSignal.timeout(EFP_TIMEOUT_MS) },
  )
  if (!res.ok) throw new Error(`EFP answered ${res.status}`)
  const json = (await res.json()) as {
    ens?: { name?: string | null; avatar?: string | null } | null
  }
  return {
    name: json.ens?.name ?? null,
    avatar: json.ens?.avatar ?? null,
  }
}

/**
 * 24h-cached EFP record, including "no name" (`{ name: null }`). Throws when
 * EFP does not answer, so an outage is never stored as an answer.
 */
export const resolveEfpEnsCached = unstable_cache(
  (lowerAddress: string): Promise<EfpEnsRecord> =>
    pgCache(`efp-ens:${lowerAddress}`, 60 * 60 * 24, () => fetchEfpEnsRecord(lowerAddress)),
  ["efp-ens", "v2"],
  { revalidate: 60 * 60 * 24, tags: ["ens"] },
)

/**
 * Cached ENS avatar lookup, keyed by address. Uses the cached name as
 * input but is itself address-keyed so future calls hit the L2 directly
 * without re-resolving the name. Same 24h TTL + ens tag as the name
 * cache so a single revalidateTag("ens") flushes both.
 */
const resolveEnsAvatarCached = unstable_cache(
  async (lowerAddress: string): Promise<string | null> => {
    return pgCache(`ens-avatar:${lowerAddress}`, 60 * 60 * 24, async () => {
      const ensName = await resolveEnsNameCached(lowerAddress)
      return ensName ? client.getEnsAvatar({ name: normalize(ensName) }) : null
    })
  },
  ["ens-avatar"],
  { revalidate: 60 * 60 * 24, tags: ["ens"] },
)

/**
 * Resolve an artist's identity (ENS name + avatar).
 *
 * Read path is a single point lookup against the persistent
 * `ens_identities` table — no TTL, no upstream call. Rows are written
 * once on first sight and live forever. When the row is missing we fall
 * through to live resolution via EFP (HTTPS) with an ENS RPC fallback,
 * then persist the result so the next read is a pure pg hit.
 *
 * Refresh: the stored row never expires on a timer. When a user updates
 * their ENS record their stored display name goes stale; surface a
 * manual invalidation route if/when that becomes a real complaint.
 */
export async function getArtistIdentity(
  address: string,
): Promise<ArtistIdentity> {
  const addr = address as Address
  const lower = address.toLowerCase()

  const stored = await readEnsIdentity(lower)
  if (stored) {
    const displayName = stored.ensName ?? truncateAddress(address)
    return {
      address: addr,
      ensName: stored.ensName,
      displayName,
      avatarUrl: stored.avatarUrl,
    }
  }

  // Rows are permanent, so store an answer and never the lack of one.
  const resolved = await withSingleFlight(`identity:${lower}`, async () => {
    const live = await resolveEnsIdentityLive(lower)
    if (live) await writeEnsIdentity(lower, live)
    return live ?? { ensName: null, avatarUrl: null }
  })
  const displayName = resolved.ensName ?? truncateAddress(address)
  return {
    address: addr,
    ensName: resolved.ensName,
    displayName,
    avatarUrl: resolved.avatarUrl,
  }
}

/**
 * Live ENS resolution for the cold path (row missing from
 * `ens_identities`); the resolved value is then persisted so subsequent
 * reads stay on the pg point-lookup path.
 *
 * Ladder, cheapest-and-richest first, all offchain until the last rung:
 *   1. EFP (HTTPS) — social-graph members, includes avatar/records.
 *   2. enstate.rs → ensideas.com (HTTPS) — full-ENS coverage with a
 *      definitive no-record signal, so "no ENS" persists null with zero
 *      chain reads.
 *   3. ENS RPC — ground-truth backstop, only when every offchain
 *      service is unreachable.
 */
/**
 * Full-ENS offchain reverse resolution — no RPC. Unlike EFP (which only
 * covers its social graph), enstate.rs and ensideas.com resolve all of
 * ENS server-side, and both give a DEFINITIVE no-record signal (enstate:
 * HTTP 404; ensideas: 200 with name:null) — which is what lets us
 * distinguish "this address has no ENS, persist null" from "the service
 * is down, fall through" before writing to the permanent table.
 */
type OffchainEnsResult =
  | { kind: "found"; name: string; avatar: string | null }
  | { kind: "none" }
  | { kind: "unavailable" }

async function fetchOffchainEnsRecord(
  lowerAddress: string,
): Promise<OffchainEnsResult> {
  // enstate.rs: 200 = record found, 404 = definitively no reverse record.
  try {
    const res = await fetch(`https://enstate.rs/a/${lowerAddress}`, {
      signal: AbortSignal.timeout(EFP_TIMEOUT_MS),
    })
    if (res.status === 404) return { kind: "none" }
    if (res.ok) {
      const j = (await res.json()) as { name?: string | null; avatar?: string | null }
      if (j.name) return { kind: "found", name: j.name, avatar: j.avatar ?? null }
      return { kind: "none" }
    }
  } catch {
    // timeout / network — try the next service
  }
  // ensideas: always 200; name:null = definitively no reverse record.
  try {
    const res = await fetch(
      `https://api.ensideas.com/ens/resolve/${lowerAddress}`,
      { signal: AbortSignal.timeout(EFP_TIMEOUT_MS) },
    )
    if (res.ok) {
      const j = (await res.json()) as { name?: string | null; avatar?: string | null }
      if (j.name) return { kind: "found", name: j.name, avatar: j.avatar ?? null }
      return { kind: "none" }
    }
  } catch {
    // both services unreachable
  }
  return { kind: "unavailable" }
}

async function resolveEnsIdentityLive(
  lowerAddress: string,
): Promise<{ ensName: string | null; avatarUrl: string | null } | null> {
  const efp = EFP_DISABLED ? null : await resolveEfpEnsCached(lowerAddress).catch(() => null)
  if (efp?.name) {
    return { ensName: efp.name, avatarUrl: efp.avatar }
  }
  // EFP unreachable OR returned a record with no name. EFP's coverage is
  // its social graph, not all of ENS — a name-less EFP record cannot
  // conclude "no reverse record" (seen in prod: djkero.eth reverse-
  // resolves fine while EFP returns name:null, which permanently
  // persisted a truncated-address identity). Resolve via the full-ENS
  // offchain services next; their definitive no-record answer means the
  // common no-ENS case persists null without ever touching the chain.
  const offchain = await fetchOffchainEnsRecord(lowerAddress)
  if (offchain.kind === "found") {
    return { ensName: offchain.name, avatarUrl: offchain.avatar }
  }
  if (offchain.kind === "none") {
    return { ensName: null, avatarUrl: null }
  }
  // Every offchain service is down. The chain is the last source of truth.
  // Null means nobody answered.
  let ensName: string | null
  try {
    ensName = await resolveEnsNameCached(lowerAddress)
  } catch {
    return null
  }
  const avatarUrl = await resolveEnsAvatarCached(lowerAddress).catch(() => null)
  return { ensName, avatarUrl }
}

/**
 * Convert a DiscoveredToken to the shape needed for ArtworkCard display.
 */
export function tokenToDisplayData(token: DiscoveredToken) {
  const imageUrl =
    token.mediaHttpUrl ??
    (token.metadata?.image ? ipfsToHttp(token.metadata.image) : null) ??
    "https://placehold.co/800x1000/F2F2F2/999999?text=NFT"

  return {
    contract: token.contract,
    tokenId: token.tokenId,
    title: token.metadata?.name ?? `#${token.tokenId}`,
    description: token.metadata?.description ?? "",
    imageUrl,
    creator: token.creator,
    metadataCid: token.metadataCid,
    mediaCid: token.mediaCid,
    // Narrow worker-side platform tags ("fnd-shared", "fnd-collection",
    // "srv2-shared") to the canonical PlatformId used by PlatformChip.
    platform: normalizePlatform(token.platform),
    surface: token.platform === "surface",
  }
}

function normalizePlatform(p: string): import("./platforms/types").PlatformId | undefined {
  if (p === "fnd-shared" || p === "fnd-collection" || p === "foundation") return "foundation"
  if (p === "srv2-shared" || p === "superrareV2") return "superrareV2"
  if (p === "tl" || p === "transient") return "transient"
  if (p === "mint") return "mint"
  if (p === "manifold") return "manifold"
  if (p === "sovereign") return "sovereign"
  return undefined
}

// ── Paginated artist gallery ────────────────────────────────────────────────

const MARKET_ADDRESS = NFT_MARKET[MAINNET_CHAIN_ID]
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as const
const AUCTION_RANK: Record<string, number> = { active: 0, ending: 1, listed: 2 }

export type GalleryItem = ReturnType<typeof tokenToDisplayData> & {
  thumbnailKey?: string
  /**
   * Active buy-now listing on `NFTMarket`, or null. Price serialized as a
   * decimal string because JSON can't carry bigint.
   */
  buyPrice: { seller: string; price: string } | null
  /**
   * Active Sovereign auction on the artist's house, or null. Wei amounts
   * and timestamps as decimal strings (JSON can't carry bigint).
   */
  auction: SovereignAuctionLite | null
  /**
   * Artist fallback-URI count if the token is preserved on-chain via MURI,
   * else null. Drives the gallery-tile MURI badge. Postgres-only.
   */
  muriUriCount: number | null
}

export type GalleryPage = {
  tokens: GalleryItem[]
  total: number
  page: number
  pageSize: number
  hasMore: boolean
}

/**
 * Fetch one page of an artist's gallery: refs (cached), enriched metadata
 * (cached per page), and buy-prices (one multicall per request). Used by
 * both SSR (initial paint) and the paginated API route.
 */
export async function getArtistGalleryPage(
  artistAddress: string,
  page: number,
  pageSize: number,
): Promise<GalleryPage> {
  const [mintOrder, auctionMap, fndAuctionMap] = await Promise.all([
    getCachedTokenRefs(artistAddress),
    getArtistSovereignAuctionMap(artistAddress).catch(
      (): Record<string, SovereignAuctionLite> => ({}),
    ),
    getArtistFndAuctionMap(artistAddress).catch(
      (): Record<string, SovereignAuctionLite> => ({}),
    ),
  ])
  // Sovereign (PND's own house) takes precedence; a token is escrowed in at
  // most one auction contract, so both maps won't hold the same key.
  const auctionOf = (ref: { contract: string; tokenId: string }) => {
    const key = `${ref.contract.toLowerCase()}:${ref.tokenId}`
    return auctionMap[key] ?? fndAuctionMap[key] ?? null
  }
  // Works on auction lead the whole gallery (live, ending, listed), newest
  // mint first within each group, so every page boundary stays fixed.
  const rank = (ref: { contract: string; tokenId: string }) =>
    AUCTION_RANK[auctionOf(ref)?.bucket ?? "none"] ?? 3
  const refs = mintOrder
    .map((ref, i) => ({ ref, i, r: rank(ref) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((entry) => entry.ref)
  const total = refs.length
  const start = page * pageSize
  const slice = refs.slice(start, start + pageSize)

  if (slice.length === 0) {
    return { tokens: [], total, page, pageSize, hasMore: false }
  }

  const [enriched, prices, muriCounts, deliveries] = await Promise.all([
    // Failed enrichment must reach the retry UI, not render an empty gallery.
    getCachedEnrichedPage(slice),
    // Live prices are an extra. Without them the works still show.
    within(fetchBuyPrices(slice), 2_000).catch((): Awaited<ReturnType<typeof fetchBuyPrices>> => new Map()),
    // Postgres-only MURI preservation counts for this page (no RPC).
    getMuriUriCounts(slice.map((r) => ({ contract: r.contract, tokenId: r.tokenId }))).catch(
      (): Map<string, number> => new Map(),
    ),
    // Outside the 24h enrichment cache on purpose: a thumbnail derived
    // after the page was cached still shows on the next render.
    getMediaDeliveries(slice).catch((): Map<string, MediaDelivery> => new Map()),
  ])

  const tokens: GalleryItem[] = enriched.map((token) => {
    const display = tokenToDisplayData(token)
    const key = `${token.contract.toLowerCase()}:${token.tokenId}`
    const delivery = deliveries.get(key)
    // Images only: a video token's tile plays the source, so a poster
    // must not replace it.
    const thumbnail =
      delivery?.status === "ready" && delivery.kind === "image" ? delivery.thumbnailUrl : null
    return {
      ...display,
      thumbnailKey: delivery === null ? key : undefined,
      imageUrl: thumbnail ?? display.imageUrl,
      buyPrice: prices.get(key) ?? null,
      auction: auctionOf(token),
      muriUriCount: muriCounts.get(key) ?? null,
    }
  })

  return {
    tokens,
    total,
    page,
    pageSize,
    hasMore: start + slice.length < total,
  }
}

export const ARTIST_PAGE_SIZE = 24
const ARTIST_LIVE_MS = 5 * 60_000

/**
 * An artist's profile and first page of works. Falls back to the last good
 * copy while the database is unavailable, without prices or auction state once
 * the copy is more than five minutes old.
 */
export const getArtistOverview = cache(async (address: string) => {
  const lower = address.toLowerCase()
  const { value, at } = await display(`artist:${lower}`, async () => {
    const [identity, firstPage] = await Promise.all([
      getArtistProfile(lower as Address),
      getArtistGalleryPage(lower, 0, ARTIST_PAGE_SIZE),
    ])
    return { identity, firstPage }
  }, {
    freshMs: 60_000, staleMs: ARTIST_LIVE_MS, waitMs: 3_000,
    // An empty page may only mean the works have not been found yet.
    keep: ({ firstPage }) => firstPage.total > 0,
  })
  if (Date.now() - at < ARTIST_LIVE_MS) return value
  const tokens = value.firstPage.tokens.map((token) => ({ ...token, buyPrice: null, auction: null }))
  return { ...value, firstPage: { ...value.firstPage, tokens } }
})

/**
 * Batched on-chain read of `NFTMarket.getBuyPrice` for a page of tokens.
 * Returns a map keyed by `${contract.toLowerCase()}:${tokenId}` so callers
 * can look up by the same key regardless of result ordering.
 */
async function fetchBuyPrices(
  refs: readonly { contract: Address; tokenId: string }[],
): Promise<Map<string, { seller: string; price: string } | null>> {
  const out = new Map<string, { seller: string; price: string } | null>()

  const calls = refs.map((r) => ({
    address: MARKET_ADDRESS,
    abi: nftMarketAbi,
    functionName: "getBuyPrice" as const,
    args: [r.contract, BigInt(r.tokenId)] as const,
  }))

  type MulticallEntry =
    | { status: "success"; result: unknown }
    | { status: "failure"; error: unknown }

  let results: MulticallEntry[]
  try {
    results = (await client.multicall({
      contracts: calls,
      allowFailure: true,
    })) as MulticallEntry[]
  } catch {
    // If the whole multicall failed, return all-null; the gallery still renders.
    for (const r of refs) {
      out.set(`${r.contract.toLowerCase()}:${r.tokenId}`, null)
    }
    return out
  }

  refs.forEach((r, i) => {
    const key = `${r.contract.toLowerCase()}:${r.tokenId}`
    const result = results[i]
    if (result.status !== "success") {
      out.set(key, null)
      return
    }
    const { seller, price } = result.result as { seller: string; price: bigint }
    if (seller === ZERO_ADDRESS || price === 0n) {
      out.set(key, null)
      return
    }
    out.set(key, { seller, price: price.toString() })
  })

  return out
}
