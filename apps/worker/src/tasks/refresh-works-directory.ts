/**
 * Rebuild `works_directory`, the stored copy of the public /works list that
 * the web app searches (migration 033). Reads Postgres only, no RPC.
 *
 * The new snapshot is compared with the stored rows in one transaction, so
 * readers never see a partial directory and unchanged rows are not rewritten.
 */
import { FOUNDATION_NFT, MAINNET_CHAIN_ID } from "@pin/addresses"
import { worksDirectorySnapshot } from "@pin/shared"
import { sql } from "../db.ts"
import { INDEXER_SCHEMA } from "../indexer-schema.ts"
import type { TaskResult } from "../scheduler.ts"

const columns = ["artist", "display_name", "platform", "block", "position", "title", "preview", "search"]

export async function refreshWorksDirectory(): Promise<TaskResult> {
  const [table] = await sql<{ present: boolean }[]>`
    SELECT to_regclass('public.works_directory') IS NOT NULL AS present`
  if (!table.present) return { scopeCount: 0, rowsWritten: 0 }

  const snapshot = worksDirectorySnapshot({
    schema: INDEXER_SCHEMA,
    foundation: FOUNDATION_NFT[MAINNET_CHAIN_ID].toLowerCase(),
  })
  return sql.begin(async (tx) => {
    await tx.unsafe(`CREATE TEMP TABLE next_works ON COMMIT DROP AS ${snapshot}`)
    await tx`ANALYZE next_works`
    const [{ next, current }] = await tx<{ next: number; current: number }[]>`
      SELECT (SELECT count(*) FROM next_works)::int AS next,
             (SELECT count(*) FROM works_directory)::int AS current`
    // A replaying or empty source must not wipe a good directory.
    if (next === 0 || next < current / 2) {
      throw new Error(`refusing to shrink works_directory from ${current} to ${next} rows`)
    }
    const removed = await tx`
      DELETE FROM works_directory w WHERE NOT EXISTS (
        SELECT 1 FROM next_works n WHERE n.contract = w.contract AND n.token_id = w.token_id)`
    const written = await tx.unsafe(`
      INSERT INTO works_directory AS w (contract, token_id, ${columns.join(", ")})
      SELECT contract, token_id, ${columns.join(", ")} FROM next_works
      ON CONFLICT (contract, token_id) DO UPDATE
        SET ${columns.map((c) => `${c} = EXCLUDED.${c}`).join(", ")}
        WHERE (${columns.map((c) => `w.${c}`).join(", ")})
          IS DISTINCT FROM (${columns.map((c) => `EXCLUDED.${c}`).join(", ")})`)
    await tx`
      INSERT INTO works_directory_state (id, indexer_schema, refreshed_at)
      VALUES (TRUE, ${INDEXER_SCHEMA}, now())
      ON CONFLICT (id) DO UPDATE
        SET indexer_schema = EXCLUDED.indexer_schema, refreshed_at = EXCLUDED.refreshed_at`
    return { scopeCount: next, rowsWritten: removed.count + written.count }
  }) as Promise<TaskResult>
}
