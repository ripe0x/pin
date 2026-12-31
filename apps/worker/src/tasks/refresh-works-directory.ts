/**
 * Keep the stored directories current: `works_directory`, the public /works
 * list, and `artists_directory`, the /artists list (migrations 033, 035).
 * Reads Postgres only, no RPC.
 *
 * Each new snapshot is compared with the stored rows in one transaction, so
 * readers never see a partial directory and unchanged rows are not rewritten.
 * Building it reads every indexed work, so it is skipped while no source table
 * has changed, and done anyway once an hour in case a change was missed.
 */
import { FOUNDATION_NFT, MAINNET_CHAIN_ID } from "@pin/addresses"
import { artistsDirectorySnapshot, directorySourceTables, rankWorksSql, worksDirectorySnapshot } from "@pin/shared"
import { sql } from "../db.ts"
import { INDEXER_SCHEMA } from "../indexer-schema.ts"
import type { TaskResult } from "../scheduler.ts"

const RECONCILE_MS = 60 * 60_000

let built: { changes: string; fullAt: number } | undefined

/**
 * Postgres counts the rows written to each table. A crash resets the counts,
 * and a session can take ten seconds or more to report. Neither loses a change:
 * it shows up as a difference on a later run.
 */
async function sourceChanges(): Promise<string> {
  const [{ changes }] = await sql<{ changes: string }[]>`
    SELECT coalesce(string_agg(schemaname || '.' || relname || ':'
             || (n_tup_ins + n_tup_upd + n_tup_del), ',' ORDER BY schemaname, relname), '') AS changes
    FROM pg_stat_user_tables
    WHERE schemaname || '.' || relname = ANY(${directorySourceTables(INDEXER_SCHEMA)}::text[])`
  return changes
}

type Tx = Parameters<Parameters<typeof sql.begin>[1]>[0]

/**
 * Make `table` equal to `snapshot`, touching only the rows that differ. Leaves
 * those rows' keys in the temp table `changed_<table>`.
 */
async function sync(tx: Tx, table: string, keys: string[], columns: string[], snapshot: string) {
  const [next, changed] = [`next_${table}`, `changed_${table}`]
  const row = (alias: string) => `(${columns.map((c) => `${alias}.${c}`).join(", ")})`
  await tx.unsafe(`CREATE TEMP TABLE ${next} ON COMMIT DROP AS ${snapshot}`)
  await tx.unsafe(`ANALYZE ${next}`)
  const [counts] = await tx.unsafe<{ next: number; current: number }[]>(`
    SELECT (SELECT count(*) FROM ${next})::int AS next, (SELECT count(*) FROM ${table})::int AS current`)
  // A replaying or empty source must not wipe a good directory.
  if (counts.next === 0 || counts.next < counts.current / 2) {
    throw new Error(`refusing to shrink ${table} from ${counts.current} to ${counts.next} rows`)
  }
  await tx.unsafe(`
    CREATE TEMP TABLE ${changed} ON COMMIT DROP AS
    SELECT ${keys.join(", ")}, n.platform IS NULL AS gone,
           coalesce(w.artist, w.contract) AS old_maker, coalesce(n.artist, n.contract) AS new_maker
    FROM ${next} n FULL JOIN ${table} w USING (${keys.join(", ")})
    -- platform is never null in a stored row, so a missing side always differs.
    WHERE ${row("n")} IS DISTINCT FROM ${row("w")}`)
  await tx.unsafe(`
    DELETE FROM ${table} w USING ${changed} c
    WHERE c.gone AND ${keys.map((k) => `c.${k} = w.${k}`).join(" AND ")}`)
  const all = [...keys, ...columns].join(", ")
  await tx.unsafe(`
    INSERT INTO ${table} (${all})
    SELECT ${all} FROM ${next} JOIN ${changed} USING (${keys.join(", ")})
    ON CONFLICT (${keys.join(", ")}) DO UPDATE SET ${columns.map((c) => `${c} = EXCLUDED.${c}`).join(", ")}`)
  const [{ rows }] = await tx.unsafe<{ rows: number }[]>(`SELECT count(*)::int AS rows FROM ${changed}`)
  return { size: counts.next, changed: rows }
}

export async function refreshWorksDirectory(): Promise<TaskResult> {
  // Read before building, so a change during the build triggers the next one.
  const changes = await sourceChanges()
  if (built && built.changes === changes && Date.now() - built.fullAt < RECONCILE_MS) {
    const kept = await sql`
      UPDATE works_directory_state SET refreshed_at = now()
      WHERE indexer_schema = ${INDEXER_SCHEMA} AND totals IS NOT NULL`
    if (kept.count) return { scopeCount: 0, rowsWritten: 0 }
  }

  const from = { schema: INDEXER_SCHEMA, foundation: FOUNDATION_NFT[MAINNET_CHAIN_ID].toLowerCase() }
  const at = Date.now()
  let fullAt = built?.fullAt ?? at
  const result = await sql.begin(async (tx) => {
    // One build at a time uses this. It keeps most sorting off the disk, and
    // compiling these plans costs more than it saves.
    await tx`SET LOCAL work_mem = '16MB'`
    await tx`SET LOCAL jit = off`
    const works = await sync(tx, "works_directory", ["contract", "token_id"],
      ["artist", "display_name", "platform", "block", "position", "title", "preview", "search"],
      worksDirectorySnapshot(from))
    // Rank everyone on the hourly pass, otherwise only the makers involved.
    const [state] = await tx<{ ranked: boolean }[]>`SELECT totals IS NOT NULL AS ranked FROM works_directory_state`
    const partial = state?.ranked && built && at - built.fullAt < RECONCILE_MS
    if (!partial || works.changed) {
      await tx.unsafe(rankWorksSql(partial ? "changed_works_directory" : undefined))
    }
    if (!partial) fullAt = at
    const artists = await sync(tx, "artists_directory", ["filter", "artist"],
      ["display_name", "last_action", "latest", "contract", "token_id", "platform", "title"],
      artistsDirectorySnapshot(from))
    await tx`
      INSERT INTO works_directory_state (id, indexer_schema, refreshed_at, totals)
      SELECT TRUE, ${INDEXER_SCHEMA}, now(), jsonb_object_agg(filter, n) FROM (
        SELECT coalesce(platform, 'all') AS filter, count(*)::int AS n
        FROM next_works_directory GROUP BY GROUPING SETS ((), (platform))
      ) counts
      ON CONFLICT (id) DO UPDATE SET indexer_schema = EXCLUDED.indexer_schema,
        refreshed_at = EXCLUDED.refreshed_at, totals = EXCLUDED.totals`
    return { scopeCount: works.size, rowsWritten: works.changed + artists.changed }
  }) as TaskResult
  built = { changes, fullAt }
  return result
}
