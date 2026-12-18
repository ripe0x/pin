import "server-only"
import { unstable_cache } from "next/cache"
import { formatEther, zeroAddress } from "viem"
import { publishedArtists } from "@/lib/artist-page-store"
import { shortAddress } from "@/lib/collection"
import { sql } from "@/lib/db"
import { distinctWorks, type GalleryArtist, type GalleryWork } from "@/lib/discovery"
import { getDisplayMedia, type DisplayMedia } from "@/lib/display-media"
import { withTimeout } from "@/lib/indexer-queries"
import { INDEXER_SCHEMA } from "@/lib/indexer-schema"
import { getAuctionShelf, getOpenAuctions } from "@/lib/landing-auctions"
import { editorialWorks } from "@/lib/discovery-editorial"

function profile(address: string, name?: string | null): GalleryArtist {
  const id = address.toLowerCase()
  return { address: id, name: name?.trim() || shortAddress(id), href: `/artist/${id}` }
}

function preview(media?: DisplayMedia) {
  if (!media || media.kind === "none") return { image: "" }
  return {
    thumbnailKey: media.thumbnailKey,
    image: media.kind === "video" && media.poster ? media.poster : media.src,
    video: media.kind === "video" && !media.poster,
    ratio: media.width && media.height ? media.width / media.height : undefined,
  }
}

type AttributedToken = {
  contract: string
  token_id: string
  artist: string
  ens_name: string | null
  name: string | null
}

// Bound the indexed scan *before* the attribution joins. This is a selection
// of indexed works, never a claim that the artist signed a publication.
const indexedWorks = unstable_cache(async (): Promise<GalleryWork[]> => {
  if (!sql) return []
  const tokens = await sql<AttributedToken[]>`
    WITH recent AS MATERIALIZED (
      SELECT contract, token_id, name, fetched_at
      FROM token_metadata
      WHERE NOT COALESCE(burned, false)
        AND (image_url IS NOT NULL OR animation_url IS NOT NULL)
      ORDER BY fetched_at DESC
      LIMIT 300
    ), attributed AS (
      SELECT DISTINCT ON (a.artist)
        m.contract, m.token_id, m.name, m.fetched_at, a.artist
      FROM recent m
      JOIN artist_tokens a USING (contract, token_id)
      LEFT JOIN token_owners o USING (contract, token_id)
      WHERE o.owner IS DISTINCT FROM ${zeroAddress}
        AND a.artist <> ${zeroAddress}
      ORDER BY a.artist, m.fetched_at DESC, m.contract, m.token_id
    )
    SELECT a.*, e.ens_name
    FROM attributed a
    LEFT JOIN ens_identities e ON e.address = a.artist
    ORDER BY a.fetched_at DESC, a.contract, a.token_id
    LIMIT 32
  `
  const media = await getDisplayMedia(tokens.map(t => ({ contract: t.contract, tokenId: t.token_id })))
  return tokens.map(token => ({
    ...preview(media.get(`${token.contract.toLowerCase()}:${token.token_id}`)),
    title: token.name || `Token #${token.token_id}`,
    artist: profile(token.artist, token.ens_name),
    href: `/${token.contract}/${token.token_id}`,
  })).filter(work => work.image)
}, ["gallery-indexed-works-v1"], { revalidate: 120 })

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

async function auctionWorks(full: boolean): Promise<GalleryWork[]> {
  if (!sql) return []
  const now = Date.now() / 1000
  const cards = (await (full ? getOpenAuctions() : getAuctionShelf()))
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

export const hasIndex = Boolean(sql && process.env.INDEXER_DISABLED !== "1")

export async function discovery(full = false) {
  const [pages, auctions, indexed] = await Promise.all([
    sql && withTimeout(publishedArtists, 900),
    // Allow a cold shelf rebuild and artist lookup, but keep the rest of
    // discovery available before the dedicated auction page's deadline.
    hasIndex ? withTimeout(() => auctionWorks(full), 2_500) : null,
    hasIndex ? withTimeout(indexedWorks, 900) : null,
  ])
  const published = (pages ?? []).map(({ address, name, ...work }) => ({
    ...work, artist: profile(address, name),
  }))
  const credited = (auctions ?? []).filter(work => work.artist && work.image)
  const works = distinctWorks([
    ...published,
    ...editorialWorks(),
    ...credited,
    ...(indexed ?? []),
    ...(auctions ?? []).filter(work => !work.artist && work.image),
  ])
  return { works, auctions }
}
