/**
 * v2 slim version. The v1 onchain-discovery.ts (1436 lines) carried
 * eager-scan fallbacks for every per-artist/per-token discovery path
 * — those are gone in v2; the worker owns all chain scanning.
 *
 * Only the metadata-resolution helpers stay here, used by the few
 * routes that need on-the-spot tokenURI resolution as a courtesy
 * fallback (the warm-metadata worker task populates this table within
 * minutes of a new mint discovery, so the fallback rarely fires).
 *
 * Re-exports types so legacy imports keep resolving while Phase 3
 * call-site rewires happen.
 */
import "server-only"
import { unstable_cache } from "next/cache"
import { resolveTokenMetadataWithState } from "@pin/token-metadata"
import { claimMissingMetadata, metadataOutcome, recordMetadata, type MetadataOutcome } from "@pin/token-metadata/store"
import { BaseError, ContractFunctionRevertedError, createPublicClient, parseAbi } from "viem"
import { mainnet } from "viem/chains"
import { finishDatabaseWork, sql, within } from "./db"
import { contractDeclined } from "@pin/token-metadata/contract-error"
import { pgCache } from "./pg-cache"
import { getArchiveTransport, getMainnetTransport } from "./alchemy-rpc"
import { withSingleFlight } from "./single-flight"
import { storedArtistTokensSql } from "./browse-query"

export type TokenRef = {
  contract: `0x${string}`
  tokenId: string
  creator: `0x${string}`
  collectionName: string | null
  platform: string
  /** Mint block as a decimal string (refs must stay bigint-free for
   * unstable_cache hashing). Used only for newest-first ordering. */
  mintBlock?: string
}

/**
 * Enriched token shape consumed by `<PreserveGrid>`, `<MoreFromContract>`,
 * `<WorkArtistCard>`. Preserves the v1 nested-metadata shape so components
 * don't need code changes — only the data wiring underneath changed.
 */
export type DiscoveredToken = {
  contract: `0x${string}`
  tokenId: string
  creator: `0x${string}`
  collectionName: string | null
  platform: string
  metadata?: {
    name?: string | null
    description?: string | null
    image?: string | null
    animation_url?: string | null
  } | null
  /** Resolved HTTP URL for the image (IPFS gateway-rewritten). */
  mediaHttpUrl?: string | null
  /** CID extracted from the image URL (for the /preserve flow). */
  mediaCid?: string | null
  /** CID of the metadata JSON itself (for the /preserve flow). */
  metadataCid?: string | null
  /** Current owner (lowercased), null if unknown. */
  owner?: string | null
}

function getClient() {
  return createPublicClient({ chain: mainnet, transport: getMainnetTransport() })
}

const EXISTENCE_ABI = [
  {
    type: "function",
    name: "ownerOf",
    stateMutability: "view",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [{ type: "address" }],
  },
  {
    type: "function",
    name: "supportsInterface",
    stateMutability: "view",
    inputs: [{ name: "interfaceId", type: "bytes4" }],
    outputs: [{ type: "bool" }],
  },
] as const

const ERC721_INTERFACE_ID = "0x80ac58cd" // ERC-165 id for ERC-721

/**
 * On-chain existence check, for the token-not-found UI. Returns:
 *   - `true`  — the token exists (ownerOf returned an address)
 *   - `false` — the token definitively does NOT exist (confirmed ERC-721
 *               contract, but ownerOf reverted)
 *   - `null`  — can't tell (ERC-1155 / non-standard contract, or RPC error)
 *
 * Call this ONLY when the indexer + metadata have nothing — i.e. we're about
 * to render a blank page. We must never 404 a real-but-unindexed token (the
 * indexer can lag a fresh mint, and metadata may be mid-self-heal), so we act
 * solely on a *positive* on-chain signal: ownerOf reverting on a contract we
 * confirmed is ERC-721. If we can't confirm ERC-721 or can't reach the chain,
 * we return null and the caller renders normally rather than claiming 404.
 */
export async function tokenExistsOnChain(
  contract: string,
  tokenId: string,
): Promise<boolean | null> {
  const address = contract as `0x${string}`
  let id: bigint
  try {
    id = BigInt(tokenId)
  } catch {
    return null
  }
  const client = getClient()
  try {
    await client.readContract({
      address,
      abi: EXISTENCE_ABI,
      functionName: "ownerOf",
      args: [id],
    })
    return true
  } catch (error) {
    // Only a revert says anything about the token. A timeout or a refused
    // request must not turn into "not found".
    if (!(error instanceof BaseError && error.walk((e) => e instanceof ContractFunctionRevertedError))) {
      return null
    }
    // ownerOf reverts for a nonexistent ERC-721 token and for an ERC-1155,
    // so also require the contract to be a confirmed ERC-721.
    try {
      const is721 = (await client.readContract({
        address,
        abi: EXISTENCE_ABI,
        functionName: "supportsInterface",
        args: [ERC721_INTERFACE_ID],
      })) as boolean
      return is721 ? false : null
    } catch {
      return null
    }
  }
}

export type DirectTokenMetadata = {
  name: string | null
  description: string | null
  image: string | null
  animation_url: string | null
  /** Canonical tokenURI the metadata came from (for "verify source" links). */
  rawUri: string | null
  /**
   * Token no longer exists on-chain (burned / never minted) — the `tokenURI`
   * read reverted with a nonexistent-token error. Definitive: the token page
   * 404s on it and artist grids filter it out. Resolved for free from the
   * metadata read, so no extra `ownerOf` call.
   */
  burned: boolean
}

type MetadataRow = {
  name: string | null
  description: string | null
  image_url: string | null
  animation_url: string | null
  raw_uri: string | null
  burned: boolean
}

async function storedMetadata(contract: string, tokenId: string): Promise<DirectTokenMetadata | null> {
  if (!sql) return null
  const [row] = await sql<MetadataRow[]>`
    SELECT name, description, image_url, animation_url, raw_uri, burned
    FROM token_metadata
    WHERE contract = ${contract} AND token_id = ${tokenId}
    LIMIT 1
  `
  return row ? {
    name: row.name,
    description: row.description,
    image: row.image_url,
    animation_url: row.animation_url,
    rawUri: row.raw_uri,
    burned: row.burned,
  } : null
}

const isBlank = (meta: DirectTokenMetadata | null) =>
  !meta || !(meta.burned || meta.name || meta.description || meta.image || meta.animation_url)

/**
 * Stored metadata for a token, or a live lookup when nothing usable is stored.
 *
 * The worker normally fills the table within minutes of a mint. This covers a
 * visit before that, and artists the worker does not scan. The lookup is
 * claimed first, so a crowd opening one new token causes one chain read. A
 * visitor who loses the claim gets what is stored, even if that is nothing.
 *
 * Throws when the database cannot answer. Null means it answered: unknown.
 */
export async function resolveTokenMetadataDirect(
  contract: string,
  tokenId: string,
): Promise<DirectTokenMetadata | null> {
  if (!sql) return null
  const c = contract.toLowerCase()
  const stored = await storedMetadata(c, tokenId)
  if (!isBlank(stored)) return stored
  return lookUpMetadata(c, tokenId, stored)
}

function lookUpMetadata(
  contract: string,
  tokenId: string,
  stored: DirectTokenMetadata | null,
): Promise<DirectTokenMetadata | null> {
  const db = sql
  if (!db) return Promise.resolve(stored)
  return withSingleFlight(`metadata:${contract}:${tokenId}`, () => finishDatabaseWork((async () => {
    if (!(await claimMissingMetadata(db, { contract, tokenId }))) return stored
    const startedAt = new Date()
    const outcome = await resolveTokenMetadataWithState(getClient(), contract, tokenId)
      .then(metadataOutcome)
      .catch((error: Error): MetadataOutcome => ({ kind: "nothing", reason: error.message.slice(0, 300) }))
    await recordMetadata(db, { contract, tokenId }, outcome, { startedAt })
    return storedMetadata(contract, tokenId)
  })()))
}

// A directory cover is evidence of a stored work. Read the same sources
// first, including historical mints, without relying on an RPC fallback.
// Let database failures reach the route's retry UI instead of caching zero.
export async function discoverArtistTokenRefs(
  artistAddress: string,
): Promise<TokenRef[]> {
  if (!sql) return []
  const artist = artistAddress.toLowerCase() as `0x${string}`
  // Sibling works can still be streaming when the caller disconnects.
  const started = Date.now()
  const rows = await finishDatabaseWork(sql.unsafe<{
    contract: `0x${string}`
    token_id: string
    platform: string
    mint_block: string | null
  }[]>(`SELECT * FROM (${storedArtistTokensSql}) AS refs
        ORDER BY mint_block DESC NULLS LAST, mint_log_index DESC, contract, token_id`, [artist]).catch((error: unknown) => {
    const code = (error as { code?: string } | null)?.code
    console.warn("[artist-refs] lookup failed", { code, elapsedMs: Date.now() - started })
    throw error
  }))
  const stored: TokenRef[] = rows.map((r) => ({
    contract: r.contract,
    tokenId: r.token_id,
    creator: artist,
    collectionName: null,
    platform: r.platform,
    mintBlock: r.mint_block ?? undefined,
  }))

  // The older Foundation fallback can still add mints missing from storage.
  // Never drop the stored inventory when that optional lookup fails.
  const indexed = stored.filter((r) => r.platform === "fnd-collection" && r.mintBlock != null)
  try {
    // The scan reads the chain. A visitor waits briefly; a slower scan finishes
    // in the background and is there for the next one.
    const extra = await within(
      discoverCollectionRefs(artist, [...new Set(indexed.map((r) => r.contract))]),
      COLLECTION_SCAN_WAIT_MS,
    ).catch((error: unknown) => {
      if (error instanceof IncompleteRefs) return error.refs
      throw error
    })
    if (!extra.length) return stored
    const seen = new Set(stored.map((r) => `${r.contract}:${r.tokenId}`))
    const missing = extra.filter((r) => !seen.has(`${r.contract}:${r.tokenId}`))
    const gone = await findGoneTokens(missing)
    return [...stored, ...missing.filter((r) => !gone.has(`${r.contract}:${r.tokenId}`))].sort((a, b) => {
      const ab = BigInt(a.mintBlock ?? 0)
      const bb = BigInt(b.mintBlock ?? 0)
      return ab === bb ? 0 : ab > bb ? -1 : 1
    })
  } catch (error) {
    if (!stored.length) throw error
    return stored
  }
}

/**
 * Given a set of token refs, return the keys (`contract:tokenId`, contract
 * lowercased) of those confirmed to no longer exist on-chain — burned per
 * `token_metadata.burned`, or owned by the zero address per `token_owners`.
 * One bounded Postgres query, no RPC.
 */
async function findGoneTokens(
  refs: ReadonlyArray<{ contract: string; tokenId: string }>,
): Promise<Set<string>> {
  if (!sql || refs.length === 0) return new Set()
  const contracts = refs.map((r) => r.contract.toLowerCase())
  const tokenIds = refs.map((r) => String(r.tokenId))
  const rows = (await sql`
    WITH wanted (contract, token_id) AS (
      SELECT DISTINCT * FROM unnest(
        ${contracts}::text[],
        ${tokenIds}::text[]
      ) AS t(contract, token_id)
    )
    SELECT w.contract, w.token_id
    FROM wanted w
    WHERE EXISTS (
      SELECT 1 FROM token_metadata m
      WHERE m.contract = w.contract AND m.token_id = w.token_id AND m.burned
    ) OR EXISTS (
      SELECT 1 FROM token_owners o
      WHERE o.contract = w.contract AND o.token_id = w.token_id
        AND o.owner = '0x0000000000000000000000000000000000000000'
    )
  `) as Array<{ contract: string; token_id: string }>
  return new Set(rows.map((r) => `${r.contract}:${r.token_id}`))
}

const COLLECTION_SCAN_WAIT_MS = 2_500

// Some collections could not be read. Show what was found without caching it.
class IncompleteRefs extends Error {
  #refs: TokenRef[]
  constructor(refs: TokenRef[]) {
    super("collection scan incomplete")
    this.#refs = refs
  }
  get refs() { return this.#refs }
}

// Keep the legacy scan's daily ceiling independent of the directory refresh.
const discoverCollectionRefs = unstable_cache(
  (artist: string, indexed: string[]) => finishDatabaseWork(loadCollectionRefs(artist, indexed)),
  ["artist-collection-refs"],
  { revalidate: 86_400, tags: ["artist-refs"] },
)

async function loadCollectionRefs(
  artist: string,
  indexed: string[],
): Promise<TokenRef[]> {
  if (!sql) return []
  // Keep the existing cap on unscanned legacy Foundation collections.
  const collections = await sql.unsafe<{ collection: string; deploy_block: string }[]>(
    `SELECT collection, deploy_block::text AS deploy_block
     FROM fnd_collections_seed WHERE creator = $1
     ORDER BY deploy_block DESC LIMIT 40`,
    [artist],
  )
  const refs: TokenRef[] = []
  // Worker-scanned collections already contribute their tokens via
  // artist_tokens — only enumerate collections the index doesn't cover.
  const unscanned = collections.filter((c) => !indexed.includes(c.collection))
  let failed = false
  const enumerated = await Promise.all(
    unscanned.map((c) =>
      readCollectionMintRefsOnchain(c.collection, artist, c.deploy_block).catch(() => {
        failed = true
        return [] as Array<{ tokenId: string; mintBlock: string }>
      }),
    ),
  )
  enumerated.forEach((mints, i) => {
    for (const m of mints) {
      refs.push({
        contract: unscanned[i].collection as `0x${string}`,
        tokenId: m.tokenId,
        creator: artist as `0x${string}`,
        collectionName: null,
        platform: "fnd-collection",
        mintBlock: m.mintBlock,
      })
    }
  })
  if (failed) throw new IncompleteRefs(refs)
  return refs
}

/**
 * Enumerate an FND collection clone's mints to its artist — the same
 * Transfer-from-zero semantics the worker scanner uses, as a courtesy
 * read for unadmitted artists. One full-range topic-filtered getLogs
 * per (collection, artist), 24h pgCache. Throws when the chain cannot be read,
 * so a failure is never stored as "no works".
 */
async function readCollectionMintRefsOnchain(
  contract: string,
  artist: string,
  deployBlock: string,
): Promise<Array<{ tokenId: string; mintBlock: string }>> {
  return pgCache(`collection-mints:${contract}:${artist}`, 60 * 60 * 24, async () => {
    const client = createPublicClient({ chain: mainnet, transport: getArchiveTransport() })
    const logs = await client.getLogs({
      address: contract as `0x${string}`,
      event: TRANSFER_EVENT,
      args: {
        from: "0x0000000000000000000000000000000000000000",
        to: artist as `0x${string}`,
      },
      fromBlock: BigInt(deployBlock),
      toBlock: "latest",
    })
    return logs
      .filter((l) => l.args.tokenId !== undefined && l.blockNumber !== null)
      .map((l) => ({
        tokenId: l.args.tokenId!.toString(),
        mintBlock: l.blockNumber!.toString(),
      }))
  })
}

const CREATOR_ABI = parseAbi([
  "function tokenCreator(uint256 tokenId) view returns (address)",
  "function owner() view returns (address)",
])

const TRANSFER_EVENT = parseAbi([
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
])[0]

export type TokenTransfer = {
  from: string
  to: string
  /** Unix seconds; 0 when the block time could not be read. */
  timestamp: number
  txHash: string
}

/**
 * One token's ERC-721 transfers from the chain, newest first, for tokens the
 * worker does not scan. Called only when a visitor opens the history.
 *
 * Every public provider refuses a log query over the whole chain, so this goes
 * straight to the configured archive provider, where it costs money. Kept for
 * six hours, and an expired copy is reused if the chain cannot be read. Throws
 * when nothing can be shown.
 */
export function readTokenTransfersOnchain(contract: string, tokenId: string): Promise<TokenTransfer[]> {
  const key = `token-transfers:${contract}:${tokenId}`
  return withSingleFlight(key, () => pgCache(key, 60 * 60 * 6, async () => {
    const logs = await createPublicClient({ chain: mainnet, transport: getArchiveTransport() }).getLogs({
      address: contract as `0x${string}`,
      event: TRANSFER_EVENT,
      args: { tokenId: BigInt(tokenId) },
      fromBlock: 0n,
      toBlock: "latest",
    })
    const recent = logs.slice(-50).filter((l) => l.blockNumber !== null && l.args.from && l.args.to)
    // Most providers put the block time on the log. Read the rest together.
    const times = new Map<bigint, number>()
    for (const log of recent) {
      const time = (log as { blockTimestamp?: string | bigint }).blockTimestamp
      times.set(log.blockNumber!, time ? Number(time) : times.get(log.blockNumber!) ?? 0)
    }
    const client = getClient()
    await Promise.all([...times].filter(([, time]) => !time).map(async ([blockNumber]) => {
      const block = await client.getBlock({ blockNumber }).catch(() => null)
      if (block) times.set(blockNumber, Number(block.timestamp))
    }))
    return recent.map((l) => ({
      from: l.args.from!.toLowerCase(),
      to: l.args.to!.toLowerCase(),
      timestamp: times.get(l.blockNumber!) ?? 0,
      txHash: l.transactionHash ?? "",
    }))
  }, { shouldCache: (moves) => moves.every((m) => m.timestamp > 0), staleOnError: true })).then((moves) => [...moves].reverse())
}

const ZERO_ADDR = "0x0000000000000000000000000000000000000000"

/**
 * On-chain creator for tokens with no stored attribution (see
 * `storedCreatorSql`). Throws when the chain cannot be read.
 *
 * Ladder: `tokenCreator(tokenId)` first (Foundation shared + collection
 * clones and SuperRare V2 all implement it, and it's per-token correct),
 * then `owner()` (artist-deployed Ownable clones — FND/TL/Manifold/Mint
 * style — where the artist owns the contract). Shared multi-artist
 * contracts all implement tokenCreator, so the owner() rung only fires
 * for single-artist clones where owner ≈ creator.
 *
 * Creator is immutable in practice → 30-day pgCache; at most two
 * eth_calls per unindexed token per month.
 */
export function readTokenCreatorOnchain(
  contract: string,
  tokenId: string,
): Promise<string | null> {
  const key = `token-creator:${contract}:${tokenId}`
  return withSingleFlight(key, () => pgCache(key, 60 * 60 * 24 * 30, async () => {
    const client = getClient()
    const address = contract as `0x${string}`
    const ask = (read: Promise<string>) => read.then((value) => {
      const creator = value.toLowerCase()
      return creator === ZERO_ADDR ? null : creator
    }).catch((error: unknown) => {
      // A contract without this function says so. A provider failure proves
      // nothing, and must not be remembered as "no creator" for a month.
      if (contractDeclined(error)) return null
      throw error
    })
    return await ask(client.readContract({ address, abi: CREATOR_ABI, functionName: "tokenCreator", args: [BigInt(tokenId)] }))
      ?? await ask(client.readContract({ address, abi: CREATOR_ABI, functionName: "owner" }))
  }))
}

/**
 * Foundation-pinned tokens for the /preserve flow. Takes the artist's
 * token refs (`getCachedTokenRefs`, the same list the artist page shows)
 * and keeps the Foundation ones: shared 1/1 + their per-artist
 * collections, with the raw tokenURI for IPFS pinning.
 *
 * The refs must come from the artist page's discovery, not the indexed
 * tables alone: unadmitted artists have no indexed rows and their works
 * exist only through the FND seed fallback, so an index-only read showed
 * them "Found 0 works" while their page listed every work.
 */
export async function discoverFoundationPinnedTokens(
  refs: readonly TokenRef[],
): Promise<DiscoveredToken[]> {
  const fnd = refs.filter(
    (r) => r.platform === "fnd-shared" || r.platform === "fnd-collection",
  )
  if (!sql || fnd.length === 0) return []

  const rows = (await sql`
    WITH wanted (contract, token_id) AS (
      SELECT DISTINCT * FROM unnest(
        ${fnd.map((r) => r.contract.toLowerCase())}::text[],
        ${fnd.map((r) => String(r.tokenId))}::text[]
      ) AS t(contract, token_id)
    )
    SELECT w.contract, w.token_id,
           m.name, m.description, m.image_url, m.animation_url, m.raw_uri
    FROM wanted w
    JOIN token_metadata m
      ON m.contract = w.contract AND m.token_id = w.token_id
  `) as Array<{
    contract: string
    token_id: string
    name: string | null
    description: string | null
    image_url: string | null
    animation_url: string | null
    raw_uri: string | null
  }>
  const byKey = new Map(rows.map((r) => [`${r.contract}:${r.token_id}`, r]))

  const { ipfsToHttp, extractCid } = await import("@pin/shared")

  // Same shape enrichTokens returns (the page renders and pins from it),
  // plus metadataCid from the stored tokenURI: the CID /preserve pins for
  // the metadata JSON.
  return fnd.map((ref) => {
    const r = byKey.get(`${ref.contract.toLowerCase()}:${ref.tokenId}`)
    const image = r?.image_url ?? null
    return {
      ...ref,
      metadata: r
        ? {
            name: r.name,
            description: r.description,
            image,
            animation_url: r.animation_url,
          }
        : null,
      mediaHttpUrl: image ? ipfsToHttp(image) : null,
      mediaCid: image ? extractCid(image) : null,
      metadataCid: r?.raw_uri ? extractCid(r.raw_uri) : null,
    }
  })
}

/**
 * Per-page enrichment. v1 multicalled ownerOf + per-token metadata; v2
 * reads from `token_owners` + `token_metadata`. Pure SELECT.
 */
// Layer-2 abuse backstop for the courtesy metadata resolution below: a
// per-instance budget of resolutions per minute. The layer-1 defense is
// the crawler user-agent gate at the gallery call site (declared bots
// get a Postgres-only render), but user agents can be spoofed — this
// bucket hard-caps what a spoofed sweep can spend. Humans browsing a few
// pages a minute never hit it; over budget, tiles render as placeholders
// and self-heal on a later view (the resolver writes through, so every
// granted resolution is permanent progress).
const RESOLVE_BUDGET_PER_WINDOW = 120
const RESOLVE_WINDOW_MS = 60_000
let resolveWindowStart = 0
let resolveBudgetSpent = 0
function takeResolveBudget(wanted: number): number {
  const now = Date.now()
  if (now - resolveWindowStart > RESOLVE_WINDOW_MS) {
    resolveWindowStart = now
    resolveBudgetSpent = 0
  }
  const granted = Math.max(
    0,
    Math.min(wanted, RESOLVE_BUDGET_PER_WINDOW - resolveBudgetSpent),
  )
  resolveBudgetSpent += granted
  return granted
}

export async function enrichTokens(
  refs: readonly TokenRef[],
  opts?: {
    /**
     * Resolve missing metadata from the chain (default true). Pass false
     * for crawler-triggered renders: bots get whatever token_metadata
     * already holds, and never spend tokenURI/IPFS reads.
     */
    resolveMissing?: boolean
  },
): Promise<DiscoveredToken[]> {
  if (refs.length === 0 || !sql) return []

  const keys = refs.map((r) => `${r.contract.toLowerCase()}:${r.tokenId}`)
  const pairs = refs.map((r) => [r.contract.toLowerCase(), r.tokenId] as const)

  // Build a (contract, tokenId) in-list for the JOIN.
  const rows = (await sql`
    WITH wanted (contract, token_id) AS (
      SELECT * FROM unnest(
        ${pairs.map((p) => p[0])}::text[],
        ${pairs.map((p) => p[1])}::text[]
      ) AS t(contract, token_id)
    )
    SELECT w.contract, w.token_id,
           m.name, m.description, m.image_url, m.animation_url,
           o.owner
    FROM wanted w
    LEFT JOIN token_metadata m
      ON m.contract = w.contract AND m.token_id = w.token_id
    LEFT JOIN token_owners o
      ON o.contract = w.contract AND o.token_id = w.token_id
  `) as Array<{
    contract: string
    token_id: string
    name: string | null
    description: string | null
    image_url: string | null
    animation_url: string | null
    owner: string | null
  }>

  const byKey = new Map<string, typeof rows[number]>()
  for (const r of rows) byKey.set(`${r.contract}:${r.token_id}`, r)

  // Courtesy fill for tokens the worker never warmed (unclaimed artists'
  // seed-discovered works): resolve missing metadata on the spot via
  // resolveTokenMetadataDirect, which writes through to token_metadata —
  // each token resolves once ever, then everyone reads it from Postgres.
  // Bounded: gallery pages call this with ~24 refs; the cap keeps legacy
  // full-array callers from fanning out hundreds of tokenURI+IPFS reads
  // in one render (uncapped remainder fills on subsequent views).
  const MISSING_RESOLVE_CAP = 30
  const RESOLVE_CONCURRENCY = 8
  // Show the page with what has arrived by then. The rest is stored as it
  // comes in and appears on the next view.
  const RESOLVE_WAIT_MS = 2_000
  const wanted = opts?.resolveMissing === false
    ? []
    : refs
        .filter((ref) => {
          const r = byKey.get(`${ref.contract.toLowerCase()}:${ref.tokenId}`)
          return !r || !(r.name || r.description || r.image_url || r.animation_url)
        })
        .slice(0, MISSING_RESOLVE_CAP)
  const missing = wanted.slice(0, takeResolveBudget(wanted.length))
  if (missing.length > 0) {
    let cursor = 0
    await within(Promise.all(
      Array.from({ length: Math.min(RESOLVE_CONCURRENCY, missing.length) }, async () => {
        while (cursor < missing.length) {
          const ref = missing[cursor++]
          const meta = await resolveTokenMetadataDirect(
            ref.contract,
            ref.tokenId,
          ).catch(() => null)
          if (!meta) continue
          byKey.set(`${ref.contract.toLowerCase()}:${ref.tokenId}`, {
            contract: ref.contract.toLowerCase(),
            token_id: ref.tokenId,
            name: meta.name,
            description: meta.description,
            image_url: meta.image,
            animation_url: meta.animation_url,
            owner:
              byKey.get(`${ref.contract.toLowerCase()}:${ref.tokenId}`)?.owner ??
              null,
          })
        }
      }),
    ), RESOLVE_WAIT_MS).catch(() => undefined)
  }

  const { ipfsToHttp, extractCid } = await import("@pin/shared")

  return refs.map((ref) => {
    const r = byKey.get(`${ref.contract.toLowerCase()}:${ref.tokenId}`)
    const image = r?.image_url ?? null
    const animation = r?.animation_url ?? null
    const mediaHttpUrl = image ? ipfsToHttp(image) : null
    const mediaCid = image ? extractCid(image) : null
    return {
      ...ref,
      metadata:
        r?.name || r?.description || image || animation
          ? {
              name: r?.name ?? null,
              description: r?.description ?? null,
              image,
              animation_url: animation,
            }
          : null,
      mediaHttpUrl,
      mediaCid,
      metadataCid: null,
      owner: r?.owner ?? null,
    }
  })
}
