/**
 * The only code that writes `token_metadata` (migrations 004, 024, 031, 034).
 *
 * The web app, the worker and the platform scanners all learn about the same
 * tokens at the same time. These rules hold whichever finishes last:
 *
 *   - Only a definitive answer (content, or a confirmed burn) changes what
 *     is stored. A failed attempt records the attempt and nothing else.
 *   - An answer from an older read never replaces one from a newer read.
 *   - The newest answer wins whole. If the artist removes an image, it goes.
 *   - Only scheduled attempts move the worker's schedule. A visitor's attempt
 *     neither delays nor resets it.
 */
import type { TokenMetadata, TokenMetadataResult } from "./index.ts"

// Both apps bring their own postgres.js client.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sql = (strings: TemplateStringsArray, ...values: any[]) => PromiseLike<any>

export type MetadataOutcome =
  | { kind: "content"; metadata: TokenMetadata }
  | { kind: "burned" }
  | { kind: "nothing"; reason: string }

type Ref = { contract: string; tokenId: string }

const text = (value: unknown) => typeof value === "string" && value.trim() ? value : null

export function hasContent(meta: TokenMetadata | null | undefined): meta is TokenMetadata {
  return !!meta && [meta.name, meta.description, meta.image, meta.animation_url].some(text)
}

/** What a resolver result proves. Anything short of proof is "nothing". */
export function metadataOutcome({ metadata, exists }: TokenMetadataResult): MetadataOutcome {
  if (hasContent(metadata)) return { kind: "content", metadata }
  if (exists === false) return { kind: "burned" }
  return { kind: "nothing", reason: exists ? "metadata source gave no usable answer" : "no metadata address from the contract" }
}

/**
 * Store the result of one attempt.
 *
 * `startedAt` is when the attempt began reading, not when it finished.
 * `scheduled` marks the worker's own retry loop. Returns whether the stored
 * answer changed hands, which is false for failures and late results.
 */
export async function recordMetadata(
  sql: Sql,
  { contract, tokenId }: Ref,
  outcome: MetadataOutcome,
  { startedAt, scheduled = false }: { startedAt: Date; scheduled?: boolean },
): Promise<boolean> {
  const c = contract.toLowerCase()
  if (outcome.kind === "nothing") {
    const step = scheduled ? 1 : 0
    // The schedule doubles from 5 minutes to a week, with up to 20% spread so
    // tokens that failed together do not retry together.
    await sql`
      INSERT INTO token_metadata AS m
        (contract, token_id, fetched_at, fetch_attempts, next_attempt_at, last_error)
      VALUES (${c}, ${tokenId}, NOW(), ${step}::int, NOW() + INTERVAL '5 minutes', ${outcome.reason})
      ON CONFLICT (contract, token_id) DO UPDATE SET
        fetched_at = NOW(),
        last_error = EXCLUDED.last_error,
        fetch_attempts = m.fetch_attempts + ${step}::int,
        next_attempt_at = CASE WHEN ${scheduled}::boolean
          THEN NOW() + (1 + random() * 0.2) * LEAST(
            INTERVAL '5 minutes' * power(2, LEAST(m.fetch_attempts + 1, 20)), INTERVAL '7 days')
          ELSE m.next_attempt_at END
    `
    return false
  }

  const meta = outcome.kind === "content" ? outcome.metadata : null
  const burned = outcome.kind === "burned"
  // A burn keeps the last known title and artwork on file; readers hide the
  // token by its flag. If a reorg undoes the burn, the next answer clears it.
  const rows = await sql`
    INSERT INTO token_metadata AS m
      (contract, token_id, name, description, image_url, animation_url, raw_uri, burned,
       fetched_at, fetch_attempts, resolved_at)
    VALUES
      (${c}, ${tokenId}, ${text(meta?.name)}, ${text(meta?.description)}, ${text(meta?.image)},
       ${text(meta?.animation_url)}, ${text(meta?.uri)}, ${burned}, NOW(), 0, ${startedAt})
    ON CONFLICT (contract, token_id) DO UPDATE SET
      name = CASE WHEN EXCLUDED.burned THEN m.name ELSE EXCLUDED.name END,
      description = CASE WHEN EXCLUDED.burned THEN m.description ELSE EXCLUDED.description END,
      image_url = CASE WHEN EXCLUDED.burned THEN m.image_url ELSE EXCLUDED.image_url END,
      animation_url = CASE WHEN EXCLUDED.burned THEN m.animation_url ELSE EXCLUDED.animation_url END,
      -- An inline data: document has no address to link to.
      raw_uri = CASE WHEN EXCLUDED.burned THEN m.raw_uri ELSE EXCLUDED.raw_uri END,
      burned = EXCLUDED.burned,
      fetched_at = NOW(), fetch_attempts = 0, next_attempt_at = NULL, last_error = NULL,
      resolved_at = EXCLUDED.resolved_at
    WHERE m.resolved_at IS NULL OR m.resolved_at <= EXCLUDED.resolved_at
    RETURNING 1 AS stored
  `
  return rows.length > 0
}

/**
 * Store what a third-party index reports about a token. It can fill in and
 * update fields but proves nothing by omission, so blanks are ignored and the
 * burn flag and retry schedule stay as they are. Unchanged rows are not
 * rewritten.
 */
export async function recordIndexedMetadata(
  sql: Sql,
  { contract, tokenId }: Ref,
  meta: { name?: string | null; description?: string | null; image?: string | null; animation_url?: string | null; uri?: string | null },
): Promise<void> {
  await sql`
    INSERT INTO token_metadata AS m
      (contract, token_id, name, description, image_url, animation_url, raw_uri, fetched_at)
    VALUES
      (${contract.toLowerCase()}, ${tokenId}, ${text(meta.name)}, ${text(meta.description)},
       ${text(meta.image)}, ${text(meta.animation_url)}, ${text(meta.uri)}, NOW())
    ON CONFLICT (contract, token_id) DO UPDATE SET
      name = COALESCE(EXCLUDED.name, m.name),
      description = COALESCE(EXCLUDED.description, m.description),
      image_url = COALESCE(EXCLUDED.image_url, m.image_url),
      animation_url = COALESCE(EXCLUDED.animation_url, m.animation_url),
      raw_uri = COALESCE(EXCLUDED.raw_uri, m.raw_uri),
      fetched_at = NOW()
    WHERE (COALESCE(EXCLUDED.name, m.name), COALESCE(EXCLUDED.description, m.description),
           COALESCE(EXCLUDED.image_url, m.image_url), COALESCE(EXCLUDED.animation_url, m.animation_url),
           COALESCE(EXCLUDED.raw_uri, m.raw_uri))
      IS DISTINCT FROM (m.name, m.description, m.image_url, m.animation_url, m.raw_uri)
  `
}

/**
 * Take the right to look up a token that has no content yet, on behalf of a
 * visitor. One caller wins across every web instance and the rest skip the
 * work. The claim lapses by itself, so a killed request blocks nobody.
 */
export async function claimMissingMetadata(sql: Sql, { contract, tokenId }: Ref): Promise<boolean> {
  const rows = await sql`
    INSERT INTO token_metadata AS m (contract, token_id, fetched_at, next_attempt_at)
    VALUES (${contract.toLowerCase()}, ${tokenId}, NOW(), NOW() + INTERVAL '5 minutes')
    ON CONFLICT (contract, token_id) DO UPDATE SET
      fetched_at = NOW(),
      -- Pin the worker's schedule before fetched_at moves.
      next_attempt_at = COALESCE(m.next_attempt_at, m.fetched_at
        + LEAST(INTERVAL '5 minutes' * power(2, LEAST(m.fetch_attempts, 20)), INTERVAL '7 days'))
    WHERE m.name IS NULL AND m.description IS NULL AND m.image_url IS NULL AND m.animation_url IS NULL
      AND NOT m.burned AND m.fetched_at < NOW() - INTERVAL '1 minute'
    RETURNING 1 AS claimed
  `
  return rows.length > 0
}

/** Blank rows the worker should look up again, for a row aliased `m`. */
export const dueMetadataSql = `(
  m.name IS NULL AND m.description IS NULL AND m.image_url IS NULL AND m.animation_url IS NULL
  AND NOT m.burned
  AND COALESCE(m.next_attempt_at, m.fetched_at
    + LEAST(INTERVAL '5 minutes' * power(2, LEAST(m.fetch_attempts, 20)), INTERVAL '7 days')) <= NOW()
)`
