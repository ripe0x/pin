import "server-only"
import { finishDatabaseWork, sql } from "./db"
import { chooseDisplayMedia, type DisplayMedia } from "./display-media"
import { getMediaDeliveries } from "./media-delivery"

export type SiblingWork = { contract: string; tokenId: string; title: string; media: DisplayMedia }

/**
 * Other works by the same artist on the same contract, newest first.
 *
 * Reads the stored directory, which already decides authorship, burns and
 * order, instead of loading the artist's whole inventory to pick six.
 */
export async function getSiblingWorks(
  contract: string,
  artist: string,
  { excludeTokenId, limit }: { excludeTokenId: string; limit: number },
): Promise<SiblingWork[]> {
  if (!sql) return []
  const rows = await finishDatabaseWork(sql<{
    contract: string
    token_id: string
    title: string | null
    image_url: string | null
    animation_url: string | null
  }[]>`
    SELECT w.contract, w.token_id, w.title, m.image_url,
           CASE WHEN nullif(m.image_url, '') IS NULL THEN m.animation_url END AS animation_url
    FROM (
      SELECT contract, token_id, title, block, position FROM works_directory
      WHERE contract = ${contract.toLowerCase()} AND artist = ${artist.toLowerCase()}
        AND token_id <> ${excludeTokenId}
      ORDER BY block DESC NULLS LAST, position DESC, token_id
      LIMIT ${limit}
    ) w LEFT JOIN token_metadata m USING (contract, token_id)
    WHERE NOT coalesce(m.burned, false)
    ORDER BY w.block DESC NULLS LAST, w.position DESC, w.token_id
  `)
  const deliveries = await getMediaDeliveries(rows.map((r) => ({ contract: r.contract, tokenId: r.token_id })))
  return rows.map((r) => ({
    contract: r.contract,
    tokenId: r.token_id,
    title: r.title ?? `#${r.token_id}`,
    media: chooseDisplayMedia(
      { imageUrl: r.image_url, animationUrl: r.animation_url },
      deliveries.get(`${r.contract}:${r.token_id}`),
      { contract: r.contract, tokenId: r.token_id },
    ),
  }))
}
