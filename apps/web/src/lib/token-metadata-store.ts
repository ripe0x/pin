import "server-only"
import { sql } from "./db"

/**
 * Point read of the stored metadata row. Writes go through
 * `@pin/token-metadata/store`. Returns null when the token has never been
 * looked up, and when the database is unavailable.
 */
export type StoredTokenMetadata = {
  name: string | null
  description: string | null
  imageUrl: string | null
  animationUrl: string | null
  rawUri: string | null
  fetchedAt: Date
}

export async function readTokenMetadata(
  contract: string,
  tokenId: string,
): Promise<StoredTokenMetadata | null> {
  if (!sql) return null
  try {
    const rows = await sql<
      Array<{
        name: string | null
        description: string | null
        image_url: string | null
        animation_url: string | null
        raw_uri: string | null
        fetched_at: Date
      }>
    >`
      SELECT name, description, image_url, animation_url, raw_uri, fetched_at
      FROM token_metadata
      WHERE contract = ${contract.toLowerCase()} AND token_id = ${tokenId}
      LIMIT 1
    `
    if (rows.length === 0) return null
    const r = rows[0]
    return {
      name: r.name,
      description: r.description,
      imageUrl: r.image_url,
      animationUrl: r.animation_url,
      rawUri: r.raw_uri,
      fetchedAt: r.fetched_at,
    }
  } catch {
    return null
  }
}
