import "server-only"
import { finishDatabaseWork, sql } from "./db"

/**
 * Persistent ENS identity index. See `db/migrations/018_ens_identities.sql`
 * for the schema rationale. Replaces the `pgCache("efp-ens:..." / "ens:..." /
 * "ens-avatar:...", 24h)` pattern: rows live forever once written, with no
 * TTL re-resolution.
 *
 * Read API:
 *   readEnsIdentity(address): returns the stored row, or null if never
 *   fetched. A row with both fields null means "we tried, this address has
 *   no ENS record" — caller should treat as resolved-empty, NOT trigger a
 *   re-fetch.
 *   readEnsIdentities(addresses): batch form for list/grid renders. Misses
 *   stay missing rather than triggering a resolve.
 *
 * Write API:
 *   writeEnsIdentity(address, ensName, avatarUrl): upserts. Updates
 *   `resolved_at` to NOW() so any optional refresh sweep has a fresh anchor.
 *
 * When DATABASE_URL is unset, both functions no-op (read returns null,
 * write swallows). Caller falls through to live resolution. Same kill
 * switch behavior as `pgCache` and `token-metadata-store`.
 */

export type StoredEnsIdentity = {
  ensName: string | null
  avatarUrl: string | null
  resolvedAt: Date
}

/**
 * Forward lookup: ENS name → address. The reverse-resolved rows
 * `(address, ens_name)` already double as a forward index thanks to the
 * mirror: if we've seen `0xcb43.. → ripe0x.eth` we can serve
 * `ripe0x.eth → 0xcb43..` straight from pg without an RPC round-trip.
 * Returns null if we've never resolved this name.
 */
export async function readAddressByEnsName(
  ensName: string,
): Promise<string | null> {
  if (!sql) return null
  try {
    const rows = await sql<Array<{ address: string }>>`
      SELECT address
      FROM ens_identities
      WHERE LOWER(ens_name) = ${ensName.toLowerCase()}
      LIMIT 1
    `
    if (rows.length === 0) return null
    return rows[0].address
  } catch {
    return null
  }
}

export async function readEnsIdentity(
  address: string,
): Promise<StoredEnsIdentity | null> {
  if (!sql) return null
  try {
    const rows = await sql<
      Array<{
        ens_name: string | null
        avatar_url: string | null
        resolved_at: Date
      }>
    >`
      SELECT ens_name, avatar_url, resolved_at
      FROM ens_identities
      WHERE address = ${address.toLowerCase()}
      LIMIT 1
    `
    if (rows.length === 0) return null
    const r = rows[0]
    return {
      ensName: r.ens_name,
      avatarUrl: r.avatar_url,
      resolvedAt: r.resolved_at,
    }
  } catch {
    return null
  }
}

/**
 * Batch form used by browse surfaces. Missing addresses deliberately stay
 * missing: public page rendering must not turn a cache miss into ENS HTTP or
 * RPC fan-out. The worker materializes those identities asynchronously.
 */
export async function readEnsIdentities(
  addresses: readonly string[],
): Promise<Map<string, StoredEnsIdentity>> {
  if (!sql || addresses.length === 0) return new Map()
  const unique = Array.from(new Set(addresses.map((address) => address.toLowerCase())))
  try {
    const rows = await sql<
      Array<{
        address: string
        ens_name: string | null
        avatar_url: string | null
        resolved_at: Date
      }>
    >`
      SELECT address, ens_name, avatar_url, resolved_at
      FROM ens_identities
      WHERE address = ANY(${unique}::text[])
    `
    return new Map(
      rows.map((row) => [
        row.address.toLowerCase(),
        {
          ensName: row.ens_name,
          avatarUrl: row.avatar_url,
          resolvedAt: row.resolved_at,
        },
      ]),
    )
  } catch {
    return new Map()
  }
}

export type WriteEnsIdentityInput = {
  ensName: string | null
  avatarUrl: string | null
}

export async function writeEnsIdentity(
  address: string,
  input: WriteEnsIdentityInput,
): Promise<void> {
  if (!sql) return
  await finishDatabaseWork(sql`
    INSERT INTO ens_identities (address, ens_name, avatar_url, resolved_at)
    VALUES (
      ${address.toLowerCase()},
      ${input.ensName ?? null},
      ${input.avatarUrl ?? null},
      NOW()
    )
    ON CONFLICT (address) DO UPDATE
      SET ens_name = EXCLUDED.ens_name,
          avatar_url = EXCLUDED.avatar_url,
          resolved_at = EXCLUDED.resolved_at
      -- The works directory is rebuilt when this table changes.
      WHERE (ens_identities.ens_name, ens_identities.avatar_url)
        IS DISTINCT FROM (EXCLUDED.ens_name, EXCLUDED.avatar_url)
        OR ens_identities.resolved_at < NOW() - INTERVAL '7 days'
  `.catch(() => {}))
}
