import { profileStart } from "./profile-start"
import "server-only"
import { formatEther, zeroAddress } from "viem"
import { sql } from "@/lib/db"
import { preview, profile, type GalleryArtist, type GalleryWork } from "@/lib/discovery"
import { withTimeout } from "@/lib/indexer-queries"
import { INDEXER_SCHEMA } from "@/lib/indexer-schema"
import { getAuctionShelf } from "@/lib/landing-auctions"

type AttributedToken = {
  contract: string
  token_id: string
  artist: string
  ens_name: string | null
}

/**
 * Artist per token, keyed `contract:tokenId` (lowercase contract). Same
 * attribution order as the token page. Never infer authorship from the
 * listing wallet when the worker and shared contracts have no record.
 */
export async function artistCredits(tokens: { contract: string; tokenId: string }[]) {
  if (!sql || !tokens.length) return new Map<string, GalleryArtist>()
  const db = sql
  const credits = await withTimeout(async () => db.unsafe<AttributedToken[]>(`
    WITH wanted AS (
      SELECT * FROM unnest($1::text[], $2::text[]) AS t(contract, token_id)
    ), creators AS (
      SELECT w.*, lower(coalesce(a.artist, f.creator, r.creator)) AS artist
      FROM wanted w
      LEFT JOIN artist_tokens a USING (contract, token_id)
      LEFT JOIN ${INDEXER_SCHEMA}.fnd_artist_tokens f
        ON f.contract = w.contract AND f.token_id = w.token_id::numeric
      LEFT JOIN ${INDEXER_SCHEMA}.srv2_artist_tokens r
        ON r.contract = w.contract AND r.token_id = w.token_id::numeric
    )
    SELECT c.*, e.ens_name
    FROM creators c
    LEFT JOIN ens_identities e ON e.address = c.artist
    WHERE c.artist IS NOT NULL AND c.artist <> $3
  `, [tokens.map(t => t.contract.toLowerCase()), tokens.map(t => t.tokenId), zeroAddress]))
  return new Map((credits ?? []).map(c => [
    `${c.contract}:${c.token_id}`, profile(c.artist, c.ens_name),
  ]))
}

async function auctionWorks(): Promise<GalleryWork[]> {
  if (!sql) return []
  const now = Date.now() / 1000
  const cards = (await getAuctionShelf())
    .filter(card => !card.endTime || card.endTime > now)
  if (!cards.length) return []
  const creators = await artistCredits(cards.map(c => ({ contract: c.tokenContract, tokenId: c.tokenId })))
  return cards.map(card => ({
    ...preview(card.artwork),
    href: `/${card.tokenContract}/${card.tokenId}`,
    title: card.title || `Token #${card.tokenId}`,
    artist: creators.get(`${card.tokenContract.toLowerCase()}:${card.tokenId}`),
    auction: { seller: card.sellerLabel, price: formatEther(BigInt(card.priceWei)), hasBid: card.hasBid },
  }))
}

export async function featuredAuctions() {
  if (!sql || process.env.INDEXER_DISABLED === "1") return null
  const start = Date.now()
  const stop = await profileStart().catch(() => undefined)
  const cpu = process.cpuUsage()
  const lag = setTimeout(() => {
    const usage = process.cpuUsage(cpu)
    console.info("[pg-start] loop", Date.now() - start, "cpu", Math.round((usage.user + usage.system) / 1000))
  }, 100)
  console.info("[pg-start] shelf start")
  const result = await withTimeout(auctionWorks, 2_500)
  clearTimeout(lag)
  await stop?.().catch(() => undefined)
  const usage = process.cpuUsage(cpu)
  console.info("[pg-start] shelf result", result?.length ?? -1, Date.now() - start, "cpu", Math.round((usage.user + usage.system) / 1000))
  return result
}
