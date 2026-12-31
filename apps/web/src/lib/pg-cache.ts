import { finishDatabaseWork, sql } from "./db"

/**
 * Postgres-backed shared cache (L2). Sits below `unstable_cache` (L1, in-
 * process) and above the upstream fetcher (RPC / Alchemy NFT API).
 *
 * Why this layer exists: `unstable_cache` is per-instance. Netlify spins up
 * multiple Function sandboxes; each gets a cold cache. Without an L2, a
 * traffic burst across sandboxes pays the upstream cost N times even though
 * the same key is being fetched. Postgres is one box every sandbox shares,
 * so identical keys collapse to one upstream fetch per TTL window.
 *
 * **Kill switch.** When `DATABASE_URL` is unset (Postgres not provisioned
 * yet, or explicitly disabled), `sql` is null and `pgCache` short-circuits
 * to the fetcher. Behavior is identical to running without this layer at
 * all — same as the existing `unstable_cache`-only path. Drop the env var
 * to disable L2 instantly.
 *
 * **Null envelope.** The `cache_entries.value` column is JSONB NOT NULL, but
 * fetchers legitimately return `null` (no ENS for an address, no last sale
 * for a token, no on-chain metadata). Writing raw `null` violates the
 * constraint and silently fails — meaning nulls would never cache, and the
 * upstream fetcher would re-run on every request. We wrap every value as
 * `{v: value}` so `null` becomes `{v: null}` (a non-null JSONB object). Read
 * path unwraps; legacy raw values written before this change pass through
 * unchanged until they expire.
 *
 * Bigint handling: callers serialize bigints to strings before caching and
 * hydrate on the way out. Same pattern the existing `unstable_cache`
 * wrappers use, since both layers rely on JSON serialization.
 */

type Envelope<T> = { v: T }

function isEnvelope<T>(v: unknown): v is Envelope<T> {
  return (
    typeof v === "object" &&
    v !== null &&
    "v" in (v as Record<string, unknown>) &&
    Object.keys(v as Record<string, unknown>).length === 1
  )
}

/**
 * Local-fork bypass. When the app runs against a dev anvil fork
 * (NEXT_PUBLIC_USE_LOCAL_RPC=1) the L2 cache is both useless and harmful:
 * anvil reads are instant and free, so there is nothing to amortize, and
 * writing fork results into the shared (production) `cache_entries` table
 * pollutes it with rows keyed to ephemeral fork addresses. Worse, dev
 * redeploys land contracts at the SAME deterministic addresses with
 * different bytecode, so a cached result (including a cached `null`) from a
 * previous reseed silently masks the new contract's behavior for its whole
 * TTL. Bypassing entirely keeps dev always-live and never lets a fork touch
 * the prod cache.
 */
const FORK_MODE = process.env.NEXT_PUBLIC_USE_LOCAL_RPC === "1"

type CacheOptions<T> = {
  /** Return false to use a result once without storing it. */
  shouldCache?: (value: T) => boolean
  /**
   * Reuse an expired entry when the fetcher throws. Only for history and other
   * facts that stay true. A value that also holds prices, bids or owners needs
   * the function form, to drop them.
   */
  staleOnError?: true | ((value: T) => T)
}

/**
 * Read a value through the shared cache.
 *
 * The fetcher must throw when its source is unavailable. Everything it returns
 * is stored as true for the whole TTL, and a `null` that meant "the provider
 * timed out" becomes "this does not exist" for every visitor.
 */
// Register the whole operation before the first query. A background refresh
// may outlive the response while connecting, reading, or fetching a miss.
export function pgCache<T>(
  key: string,
  ttlSec: number,
  fetcher: () => Promise<T>,
  options?: CacheOptions<T> | ((value: T) => boolean),
): Promise<T> {
  const work = readThrough(key, ttlSec, fetcher, typeof options === "function" ? { shouldCache: options } : options ?? {})
  return sql && !FORK_MODE ? finishDatabaseWork(work) : work
}

async function readThrough<T>(
  key: string,
  ttlSec: number,
  fetcher: () => Promise<T>,
  { shouldCache, staleOnError }: CacheOptions<T>,
): Promise<T> {
  if (FORK_MODE || !sql) return fetcher()

  let expired: { value: T } | undefined
  try {
    const rows = await sql<Array<{ value: unknown; fresh: boolean }>>`
      SELECT value, expires_at > NOW() AS fresh
      FROM cache_entries
      WHERE key = ${key} AND (expires_at > NOW() OR ${!!staleOnError}::boolean)
      LIMIT 1
    `
    if (rows.length > 0) {
      const raw = rows[0].value
      // New format: {v: actual}. Old format: actual itself. Distinguish by
      // shape: a single-key object with key "v" is the envelope.
      const value = isEnvelope<T>(raw) ? raw.v : (raw as T)
      if (rows[0].fresh) return value
      expired = { value }
    }
  } catch {
    // The cache is unreachable. The fetcher can still answer.
    return fetcher()
  }

  let value: T
  try {
    value = await fetcher()
  } catch (error) {
    if (expired) return typeof staleOnError === "function" ? staleOnError(expired.value) : expired.value
    throw error
  }

  if (!shouldCache || shouldCache(value)) await writeCacheEntry(key, value, ttlSec)
  return value
}

// A serverless response can suspend postgres.js between Describe and Bind.
// Keep the write in the caller's promise, including during cache revalidation.
// If the database refuses the write, the freshly fetched result is still valid.
export async function writeCacheEntry<T>(key: string, value: T, ttlSec: number): Promise<void> {
  if (FORK_MODE || !sql) return
  // postgres.js auto-serializes objects to JSONB when bound to a JSONB
  // column. We use `sql.json(...)` to be explicit and to handle the cases
  // where T can be a primitive (string | null for ENS) — the helper
  // accepts any JSON-shaped value. **Critical: do NOT pre-stringify**.
  // An earlier version called `JSON.stringify(value)` and bound the
  // resulting string with a `::jsonb` cast; postgres.js then JSON-encoded
  // the string AGAIN, producing a JSONB-string-of-JSON instead of a
  // JSONB-object. Reads returned strings, callers did `.name` on them and
  // got `undefined`, and every cached metadata fell back to placeholders.
  const envelope: Envelope<T> = { v: value }
  await sql`
    INSERT INTO cache_entries (key, value, expires_at)
    VALUES (${key}, ${sql.json(envelope as never)}, NOW() + (${ttlSec} || ' seconds')::interval)
    ON CONFLICT (key) DO UPDATE
      SET value = EXCLUDED.value,
          expires_at = EXCLUDED.expires_at,
          updated_at = NOW()
  `.catch((error: unknown) => {
    // Keys can contain addresses and driver messages may include query data.
    const code = (error as { code?: string } | null)?.code
    console.warn("[pg-cache] write failed", { code: code ?? "unknown" })
  })
}

/**
 * Invalidate cached entries by key prefix. Called by:
 *   - `/api/auction/revalidate` after a bid / settle / cancel / update tx
 *     confirms (prefix = `auction:<contract>:<tokenId>`).
 *   - `/api/revalidate` when the artist gallery cache is manually flushed
 *     (prefixes = `artist-tokens:`, `artist-enriched:`, `ens:`, etc.).
 *
 * Pattern uses `LIKE` with an anchored prefix; for tag-style invalidation
 * across many keys this is fine at our scale (the cache table will be in
 * the low thousands of rows). If row counts grow much larger we'd add a
 * `tag` column with a B-tree index.
 */
export async function pgCacheInvalidate(keyPrefix: string): Promise<void> {
  if (!sql) return
  try {
    await sql`DELETE FROM cache_entries WHERE key LIKE ${keyPrefix + "%"}`
  } catch {
    // Non-fatal — the row will expire on its TTL anyway.
  }
}

/**
 * Cheap point lookup: is this key currently cached (and unexpired)? Used by
 * server components to decide between "first-time-here" and "still working"
 * loading copy without paying for the upstream fetch yet.
 *
 * Returns false on DB unavailable / disabled — the safe default is to
 * assume the cache is cold and show the more informative message.
 */
export async function pgCacheHas(key: string): Promise<boolean> {
  if (FORK_MODE || !sql) return false
  try {
    const r = await sql<Array<{ ok: number }>>`
      SELECT 1 AS ok FROM cache_entries
      WHERE key = ${key} AND expires_at > NOW()
      LIMIT 1
    `
    return r.length > 0
  } catch {
    return false
  }
}
