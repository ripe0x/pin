import "server-only"
import { finishDatabaseWork, sql } from "./db"
import { profile, type GalleryArtist } from "./discovery"
import { storedCreatorSql } from "./work-record-query"

const creditsSql = `
  WITH wanted AS (
    SELECT DISTINCT contract, token_id, contract || '-' || token_id AS key
    FROM unnest($1::text[], $2::text[]) AS t(contract, token_id)
  ), creators AS MATERIALIZED (
    SELECT w.contract, w.token_id, ${storedCreatorSql("w")} AS artist FROM wanted w
  )
  SELECT c.*, e.ens_name FROM creators c
  LEFT JOIN ens_identities e ON e.address = c.artist
  WHERE c.artist IS NOT NULL`

/**
 * Artist per token, keyed `contract:tokenId` (lowercase contract), from the
 * same records as the token page. A token nobody recorded has no entry: the
 * listing wallet is never used as credit. Throws when the database cannot
 * answer, which is not the same as "no artist".
 */
export async function artistCredits(
  tokens: readonly { contract: string; tokenId: string }[],
): Promise<Map<string, GalleryArtist>> {
  if (!tokens.length) return new Map()
  if (!sql) throw new Error("No database")
  const rows = await finishDatabaseWork(sql.unsafe<{
    contract: string
    token_id: string
    artist: string
    ens_name: string | null
  }[]>(creditsSql, [tokens.map((t) => t.contract.toLowerCase()), tokens.map((t) => t.tokenId)], { prepare: true }))
  return new Map(rows.map((r) => [`${r.contract}:${r.token_id}`, profile(r.artist, r.ens_name)]))
}
