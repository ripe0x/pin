import "server-only"
import type { Address } from "viem"
import { sql } from "../db"
import { inlineMediaUrl } from "../inline-media-url"
import { INDEXER_SCHEMA } from "../indexer-schema"
import type { ImportSource, RawWork, SkippedWork } from "./types.ts"

/**
 * Adapter that pre-populates the Catalog import planner from our own
 * indexed data — `artist_tokens` (worker-owned: fnd-collection, mint,
 * tl, manifold) UNION the Ponder-owned shared-platform tables
 * (`fnd_artist_tokens`, `srv2_artist_tokens`). Joined with
 * `token_metadata` for titles + image URLs.
 *
 * This source is artist-agnostic — every artist with any indexed
 * tokens gets a one-click prefill, no per-artist adapter required.
 * Brinkman keeps his bespoke registry adapter; this one covers
 * everyone else and complements his for the platform-side tokens.
 *
 * All indexed platforms are mainnet-only, so chainId is hardcoded to 1.
 * Shared-platform contracts (FND shared 1/1, SR V2 shared) are emitted
 * as individual tokens here — `shared-contracts.ts` filtering in the
 * planner UI keeps the artist from claiming whole shared contracts.
 *
 * Catalog dedup happens downstream in `normalize.ts` against the
 * on-chain Catalog snapshot, so we don't pre-filter already-declared
 * tokens; sending them through normalize keeps the source-of-truth
 * single and gives the artist an honest "already in catalog" count.
 */

type Row = {
  contract: string
  token_id: string
  platform: string
  name: string | null
  image_url: string | null
  raw_uri: string | null
  collection_name: string | null
}

/**
 * Platforms where the artist deployed (or owns) the underlying contract.
 * For these, "this whole contract is mine" is the right default for
 * Catalog import: one `addContract` write, claims all current + future
 * tokens.
 *
 * Excluded: 'fnd-shared' + 'srv2-shared' — those are platform-wide
 * contracts where many artists co-exist; the artist owns the TOKEN but
 * not the CONTRACT. Per-token addToken is the only safe op.
 */
const ARTIST_OWNED_PLATFORMS = new Set([
  "manifold",
  "mint",
  "fnd-collection",
  "tl",
])

export function pndIndexedSource(artist: Address): ImportSource {
  const lower = artist.toLowerCase() as Address
  return {
    id: "pnd-indexed",
    artistAddress: lower,
    displayName: "Indexed by pnd",
    sourceUrl: `/artist/${lower}`,
    fetchWorks: () => fetchPndIndexedWorks(lower),
  }
}

async function fetchPndIndexedWorks(
  artist: Address,
): Promise<{ works: RawWork[]; skipped: SkippedWork[] }> {
  if (!sql) return { works: [], skipped: [] }
  const lower = artist.toLowerCase()

  // UNION the worker-owned artist_tokens with the two Ponder shared-
  // platform tables, then LEFT JOIN token_metadata for display fields
  // and manifold_contracts for the collection-level name (only present
  // for manifold-platform contracts; other artist-owned platforms
  // currently have no per-contract name source — adapter falls back to
  // contract_identity if available later, undefined for now).
  //
  // Order: newest-deployed-contract first. The earliest mint we've
  // indexed on a contract is a reasonable proxy for its deploy time
  // (artists typically mint shortly after deploying), so we partition
  // by contract, find the min mint block, and sort contracts by that
  // min DESC. Within a contract, ascending by token_id.
  const rows = (await sql.unsafe(
    `WITH src AS (
       SELECT lower(contract) AS contract, token_id, platform,
              mint_block AS mint_block
       FROM artist_tokens WHERE artist = $1
       UNION ALL
       SELECT lower(contract), token_id::text, 'fnd-shared' AS platform,
              block_number::bigint AS mint_block
       FROM ${INDEXER_SCHEMA}.fnd_artist_tokens WHERE lower(creator) = $1
       UNION ALL
       SELECT lower(contract), token_id::text, 'srv2-shared' AS platform,
              block_number::bigint AS mint_block
       FROM ${INDEXER_SCHEMA}.srv2_artist_tokens WHERE lower(creator) = $1
     ),
     src_ranked AS (
       SELECT *,
              MIN(mint_block) OVER (PARTITION BY contract) AS contract_first_block
       FROM src
     )
     SELECT src_ranked.contract, src_ranked.token_id, src_ranked.platform,
            m.name,
            -- Inline media stays in Postgres: 3,000 onchain works would
            -- otherwise put 24 MB of images in one response.
            CASE WHEN m.image_url ILIKE 'data:image/svg%' THEN 'data:image/svg+xml,'
                 WHEN m.image_url ILIKE 'data:%' THEN 'data:image/png,'
                 ELSE m.image_url END AS image_url,
            CASE WHEN m.raw_uri ILIKE 'data:%' THEN NULL ELSE m.raw_uri END AS raw_uri,
            COALESCE(mc.collection_name, ci.name) AS collection_name
     FROM src_ranked
     LEFT JOIN token_metadata m
       ON m.contract = src_ranked.contract AND m.token_id = src_ranked.token_id
     LEFT JOIN manifold_contracts mc
       ON mc.artist = $1 AND mc.contract = src_ranked.contract
     LEFT JOIN contract_identity ci
       ON ci.address = src_ranked.contract
     ORDER BY src_ranked.contract_first_block DESC NULLS LAST,
              src_ranked.contract,
              -- numeric cast keeps token IDs in number order even when
              -- some are very large (uint256 max would overflow bigint).
              src_ranked.token_id::numeric`,
    [lower],
  )) as Row[]

  // Per-contract fallback collection name: if neither manifold_contracts
  // nor contract_identity gives us a name, derive one from the longest
  // common prefix of the per-token titles in that contract. Many older
  // Manifold deployments don't implement `name()` (revert) but the
  // token-metadata names follow a consistent pattern like
  // "O.P.P. 4" / "O.P.P. 5" / "O.P.P. 6" — the shared prefix IS the
  // collection name. Computed once per contract, attached to each row.
  const derivedByContract = deriveCollectionNames(rows)

  // Total token count per owner-controlled contract. Fetched once per
  // contract via Alchemy's getContractMetadata. The artist who deploys
  // a 1,139-token contract sees "1,139 tokens" instead of the
  // misleading "28 indexed for you" subset. Page-level revalidate=60
  // amortizes these calls.
  const ownedContracts = Array.from(
    new Set(
      rows
        .filter((r) => ARTIST_OWNED_PLATFORMS.has(r.platform))
        .map((r) => r.contract),
    ),
  )
  const totalSupplyByContract = await fetchContractTotalSupplies(ownedContracts)

  const works: RawWork[] = rows.map((r) => {
    const tokenId = BigInt(r.token_id)
    const rawImage = r.image_url ?? undefined
    const rawUri = r.raw_uri ?? undefined
    // `image_url` is stored exactly as the contract wrote it — often a
    // raw `ipfs://` URI. Browsers can't load that scheme directly (an
    // <img>/<video> won't even fire onError for it, so no fallback
    // chain ever starts) — resolve to an https gateway up front and
    // keep a *different* gateway as the second hop. Non-IPFS URLs pass
    // through; their fallback comes from raw_uri as before.
    let primary = rawImage
    let fallback: string | undefined
    if (rawImage?.startsWith("data:")) {
      primary = inlineMediaUrl(r.contract, r.token_id, rawImage)
    } else if (rawImage?.startsWith("ipfs://")) {
      const path = rawImage.slice("ipfs://".length)
      primary = `https://ipfs.io/ipfs/${path}`
      fallback = `https://dweb.link/ipfs/${path}`
    } else if (rawImage && isIpfsLike(rawImage)) {
      fallback = swapIpfsGateway(rawImage)
    } else {
      fallback = isIpfsLike(rawUri) ? toIpfsHttpUrl(rawUri) : rawUri
    }
    return {
      id: `${r.contract}:${r.token_id}`,
      title: r.name && r.name.trim() ? r.name : `#${r.token_id}`,
      chainId: 1,
      contract: r.contract as Address,
      tokenId,
      imageUrl: primary,
      imageFallbackUrl: fallback,
      // Artist-owned platforms get the "claim whole contract" default.
      // Shared platforms stay per-token (artist owns the token, not the
      // contract). See ARTIST_OWNED_PLATFORMS above for the gate.
      claimWholeContract: ARTIST_OWNED_PLATFORMS.has(r.platform),
      collectionName:
        (r.collection_name && r.collection_name.trim()) ||
        derivedByContract.get(r.contract) ||
        undefined,
      contractTotalSupply: totalSupplyByContract.get(r.contract),
    }
  })

  return { works, skipped: [] }
}

/**
 * Fetch totalSupply per contract via Alchemy's getContractMetadata.
 * Parallelized, errors swallowed (missing entries → undefined in map).
 * Caller wraps this in the page-level revalidate=60 so each contract
 * is fetched at most once per minute.
 */
async function fetchContractTotalSupplies(
  contracts: string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (contracts.length === 0) return out
  const key = process.env.ALCHEMY_API_KEY
  if (!key || key.startsWith("set-")) return out

  await Promise.all(
    contracts.map(async (contract) => {
      try {
        const res = await fetch(
          `https://eth-mainnet.g.alchemy.com/nft/v3/${key}/getContractMetadata?contractAddress=${contract}`,
          { signal: AbortSignal.timeout(8_000) },
        )
        if (!res.ok) return
        const data = (await res.json()) as { totalSupply?: string | number }
        const raw = data.totalSupply
        if (raw === undefined || raw === null) return
        const n = typeof raw === "string" ? parseInt(raw, 10) : raw
        if (Number.isFinite(n) && n > 0) out.set(contract, n)
      } catch {
        // swallow; row falls back to no count
      }
    }),
  )
  return out
}

/**
 * Per-contract heuristic: if every token in the contract shares a title
 * prefix, return that prefix (trimmed of trailing punctuation/numbers)
 * as the inferred collection name. Returns an empty map entry when the
 * inferred name is too short or all-numeric.
 *
 * Examples:
 *   "O.P.P. 4" / "O.P.P. 5" / "O.P.P. 6"     → "O.P.P."
 *   "afterglow" / "afterglow"                 → "afterglow"
 *   "Token #1" / "Token #2"                   → "Token"
 *   "Sunset" / "Mountain"                     → (no common prefix)
 *   "#1" / "#2"                               → (numeric-only, skipped)
 */
function deriveCollectionNames(rows: Row[]): Map<string, string> {
  const byContract = new Map<string, string[]>()
  for (const r of rows) {
    if (!r.name || !r.name.trim()) continue
    const list = byContract.get(r.contract) ?? []
    list.push(r.name)
    byContract.set(r.contract, list)
  }
  const out = new Map<string, string>()
  for (const [contract, titles] of byContract) {
    if (titles.length < 2) {
      // Single token: use the title as-is only if it's non-numeric.
      const t = titles[0].trim()
      if (t && !/^#?\d+$/.test(t)) out.set(contract, t)
      continue
    }
    let prefix = titles[0]
    for (let i = 1; i < titles.length && prefix.length > 0; i++) {
      const other = titles[i]
      let j = 0
      while (
        j < prefix.length &&
        j < other.length &&
        prefix[j] === other[j]
      ) {
        j++
      }
      prefix = prefix.slice(0, j)
    }
    // Strip trailing whitespace, separators, '#', and digits.
    const cleaned = prefix.replace(/[\s#\-–·.:_]+\d*\s*$/, "").trim()
    // Reject tiny or all-numeric prefixes that aren't recognizable
    // collection names.
    if (cleaned.length >= 2 && !/^#?\d+$/.test(cleaned)) {
      out.set(contract, cleaned)
    }
  }
  return out
}

function isIpfsLike(v: string | undefined): v is string {
  if (!v) return false
  return v.startsWith("ipfs://") || v.includes("/ipfs/")
}

function toIpfsHttpUrl(v: string | undefined): string | undefined {
  if (!v) return undefined
  if (v.startsWith("ipfs://")) {
    return `https://ipfs.io/ipfs/${v.slice("ipfs://".length)}`
  }
  return v
}

/**
 * Swap an `https://<some-gateway>/ipfs/<cid>...` URL to ipfs.io.
 * Cloudflare / nftstorage / web3.storage etc. all rotate pins; sending
 * the secondary attempt to a different gateway gives us a meaningful
 * second chance rather than re-hitting the same dead host.
 */
function swapIpfsGateway(url: string): string {
  const idx = url.indexOf("/ipfs/")
  if (idx < 0) return url
  return `https://ipfs.io${url.slice(idx)}`
}
