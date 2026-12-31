/**
 * Resolve tokenURI + metadata for newly discovered tokens, and look again at
 * tokens that gave no answer. `@pin/token-metadata/store` owns the rules for
 * what an answer may change and when a blank token is due again.
 */
import { sql } from "../db.ts"
import { client } from "../rpc.ts"
import { resolveTokenMetadataWithState } from "@pin/token-metadata"
import { dueMetadataSql, metadataOutcome, recordMetadata, type MetadataOutcome } from "@pin/token-metadata/store"
import type { TaskResult } from "../scheduler.ts"
import { INDEXER_SCHEMA } from "../indexer-schema.ts"

const BATCH_SIZE = Number(process.env.WARMER_BATCH_SIZE ?? "50")
const CONCURRENCY = Number(process.env.WARMER_CONCURRENCY ?? "4")

type Candidate = { contract: string; tokenId: string }

export async function findCandidates(): Promise<Candidate[]> {
  // Tokens we've discovered that have no metadata row, or a blank one that
  // is due for another look.
  //
  // Spend gate: every candidate's creator must be in known_artists.
  // Without this gate the task would warm metadata for all 50K+ SR V2
  // shared-1/1 mints (and every FND shared-1/1 mint), violating the
  // architectural invariant that known_artists is the spend ceiling
  // for all worker external spend. Tokens whose creator isn't a known
  // artist still resolve on-demand via web's
  // resolveTokenMetadataDirect with write-through, so an
  // ungated-creator's /artist page still works when visited — we just
  // don't pre-warm pessimistically.
  //
  // Probe for Ponder tables first: on a fresh deploy the indexer
  // hasn't run yet. Falling back to `artist_tokens` alone (which is
  // already gated at the scanner level) lets the worker make progress
  // during the Ponder backfill window.
  const tableExists = async (name: string) =>
    (
      (await sql`
        SELECT EXISTS (SELECT 1 FROM information_schema.tables
          WHERE table_schema = ${INDEXER_SCHEMA} AND table_name = ${name}
        ) AS ready
      `) as Array<{ ready: boolean }>
    )[0]?.ready ?? false

  const ponderReady = await tableExists("fnd_artist_tokens")
  // Surface collections (PND-native onchain works) live in a separate
  // Ponder deploy that can trail the others; gate the branch on the
  // table existing so a fresh/older schema doesn't error the query.
  const surfaceReady = await tableExists("collection_mints")

  // Surface mints carry a contiguous [first_token_id, +quantity) range
  // per event; expand to one row per token. Gated on the collection
  // owner (the artist) being in known_artists, the same spend ceiling as
  // every other branch. Their tokenURI is an onchain document — for an
  // onchain-SVG work the `image` field is a small self-contained SVG that
  // the shared resolver stores like any other image, giving the feed a
  // per-token thumbnail without a render-time chain read.
  const surfaceBranch = surfaceReady
    ? `
         UNION
         SELECT lower(cm.collection) AS contract, gs.token_id::text
           FROM ${INDEXER_SCHEMA}.collection_mints cm
           JOIN ${INDEXER_SCHEMA}.collections c ON c.collection = cm.collection
           JOIN known k ON k.address = lower(c.owner)
           CROSS JOIN LATERAL generate_series(
             cm.first_token_id::bigint,
             cm.first_token_id::bigint + cm.quantity::bigint - 1
           ) AS gs(token_id)`
    : ""

  const cte = ponderReady
    ? `WITH known AS MATERIALIZED (SELECT address FROM known_artists), discovered AS (
         -- FND shared-1/1 mints: only for creators in known_artists.
         SELECT lower(t.contract) AS contract, t.token_id::text AS token_id
           FROM ${INDEXER_SCHEMA}.fnd_artist_tokens t
           JOIN known k ON k.address = lower(t.creator)
         UNION
         -- SR V2 shared-1/1 mints: only for creators in known_artists.
         SELECT lower(t.contract), t.token_id::text
           FROM ${INDEXER_SCHEMA}.srv2_artist_tokens t
           JOIN known k ON k.address = lower(t.creator)
         UNION
         -- Worker-owned artist_tokens: already gated at scanner level
         -- but JOIN defensively in case a row pre-dates a gate change.
         SELECT lower(t.contract), t.token_id
           FROM artist_tokens t
           JOIN known k ON k.address = t.artist${surfaceBranch}
       )`
    : `WITH known AS MATERIALIZED (SELECT address FROM known_artists), discovered AS (
         SELECT lower(t.contract) AS contract, t.token_id
           FROM artist_tokens t
           JOIN known k ON k.address = t.artist
       )`

  // Quote alias as "tokenId" so postgres.js doesn't lowercase the
  // column (snake_case → JS object key mismatch caused
  // BigInt(undefined) at one point).
  const rows = (await sql.unsafe(
    `${cte}
     SELECT d.contract, d.token_id AS "tokenId"
     FROM discovered d
     LEFT JOIN token_metadata m
       ON m.contract = d.contract AND m.token_id = d.token_id
     WHERE m.contract IS NULL OR ${dueMetadataSql}
     -- New tokens first, then the longest overdue.
     ORDER BY m.contract IS NOT NULL, m.next_attempt_at NULLS FIRST, d.contract, d.token_id
     LIMIT ${BATCH_SIZE}`,
  )) as Array<Candidate>
  return rows
}

async function processOne(c: Candidate): Promise<void> {
  const startedAt = new Date()
  const outcome = await resolveTokenMetadataWithState(client, c.contract, c.tokenId)
    .then(metadataOutcome)
    .catch((err: Error): MetadataOutcome => {
      console.error(`[warm-metadata] ${c.contract}/${c.tokenId}:`, err)
      return { kind: "nothing", reason: err.message.slice(0, 300) }
    })
  await recordMetadata(sql, c, outcome, { startedAt, scheduled: true })
}

export async function warmMetadata(): Promise<TaskResult> {
  const candidates = await findCandidates()
  if (candidates.length === 0) return { scopeCount: 0, rpcCalls: 0, rowsWritten: 0 }

  let rpcCalls = 0
  let rowsWritten = 0

  // Bounded concurrency. IPFS gateways throttle above ~5.
  for (let i = 0; i < candidates.length; i += CONCURRENCY) {
    const slice = candidates.slice(i, i + CONCURRENCY)
    // One token's database error must not stop the rest of the batch.
    const results = await Promise.allSettled(slice.map(processOne))
    rpcCalls += slice.length * 2 // rough: tokenURI + IPFS fetch
    for (const [j, result] of results.entries()) {
      if (result.status === "fulfilled") rowsWritten++
      else console.error(`[warm-metadata] ${slice[j].contract}/${slice[j].tokenId}:`, result.reason)
    }
  }

  return { scopeCount: candidates.length, rpcCalls, rowsWritten }
}
