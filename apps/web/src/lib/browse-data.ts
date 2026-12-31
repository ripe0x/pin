import "server-only"
import { formatEther } from "viem"
import { finishDatabaseWork, sql } from "./db"
import { INDEXER_SCHEMA } from "./indexer-schema"
import { pageSize, type BrowseQuery, type Directory } from "./browse"
import { browseStatement, directoryStatement, listedArtistsStatement, type BrowseRow } from "./browse-query"
import { display } from "./display-store"
import { preview, profile, type GalleryWork } from "./discovery"
import { chooseDisplayMedia } from "./display-media"
import { getMediaDeliveries } from "./media-delivery"
import { images, solitudeArtist, solitudeToken } from "./solitude-gallery"

// Use the stored directories whenever the worker has filled them from the
// schema this deploy reads, however old they are: a directory that is an hour
// behind is better than rebuilding it for every visitor when the database is
// already struggling. The live query is only for the gap around a migration or
// a schema cutover. The answer is reused briefly per instance.
let directoryCheck: { stored: Promise<boolean>; expires: number } | undefined

function hasStoredDirectory(): Promise<boolean> {
  if (!directoryCheck || directoryCheck.expires < Date.now()) {
    const check = { stored: checkDirectory(), expires: Date.now() + 60_000 }
    // A failed check says nothing, so the next visitor asks again.
    check.stored.catch(() => { if (directoryCheck === check) directoryCheck = undefined })
    directoryCheck = check
  }
  return directoryCheck.stored
}

async function checkDirectory(): Promise<boolean> {
  if (!sql) return false
  try {
    const rows = await sql<{ stored: boolean }[]>`
      SELECT indexer_schema = ${INDEXER_SCHEMA} AND totals IS NOT NULL AS stored FROM works_directory_state`
    return rows[0]?.stored === true
  } catch (error) {
    // The table or column is not there yet. Anything else is an outage.
    if (["42P01", "42703"].includes((error as { code?: string }).code ?? "")) return false
    throw error
  }
}

/** Every artist in the /artists directory, for the sitemap. */
export async function listedArtists(): Promise<string[]> {
  if (!sql || process.env.INDEXER_DISABLED === "1") return []
  const rows = await hasStoredDirectory()
    ? await sql<{ artist: string }[]>`SELECT artist FROM artists_directory WHERE filter = 'all' ORDER BY artist`
    : await sql.unsafe<{ artist: string }[]>(listedArtistsStatement.text, listedArtistsStatement.values)
  return rows.map((row) => row.artist)
}

async function loadPage(kind: Directory, query: BrowseQuery) {
  if (!sql || process.env.INDEXER_DISABLED === "1") throw Error("Index unavailable")
  const { text, values } = await hasStoredDirectory()
    ? directoryStatement(kind, query)
    : browseStatement(kind, query)
  const rows = await sql.unsafe<BrowseRow[]>(text, values)
  const deliveries = await getMediaDeliveries(rows.flatMap(({ contract, token_id }) =>
    contract && token_id ? [{ contract, tokenId: token_id }] : [],
  ))
  const works = rows.map((row): GalleryWork => {
    const { contract, token_id: id } = row
    const artist = row.artist === "anton-dubrovin" ? solitudeArtist
      : row.artist ? profile(row.artist, row.display_name) : undefined
    if (!contract || !id) return { artist, title: "", image: "", href: artist!.href }

    const solitude = contract === solitudeToken
    const href = solitude ? `/mint/form-of-solitude/${id}`
      : row.platform === "surface" ? `/collections/${contract}/${id}` : `/${contract}/${id}`
    const art = preview(chooseDisplayMedia(
      { imageUrl: row.image_url, animationUrl: row.animation_url },
      deliveries.get(`${contract}:${id}`),
      { contract, tokenId: id },
    ))
    const capture = solitude && images[Number(id) - 1]
    return {
      href, artist, title: row.title || "Token #" + id, ...art,
      image: art.image || (capture ? "https://arweave.net/" + capture : ""),
      auction: row.seller && row.price ? {
        seller: profile(row.seller).name, price: formatEther(BigInt(row.price)), hasBid: !!row.has_bid,
      } : undefined,
    }
  })
  const total = rows[0]?.total ?? 0
  return { works, total, hasMore: query.page * pageSize < total, unavailable: false }
}

// Keep frequently shared pages, never arbitrary searches or every deep link.
// Auction terms on a card are dropped once a page is older than five minutes.
const LIVE_MS = 5 * 60_000
const policy = { freshMs: 30_000, staleMs: 10 * 60_000, waitMs: 2_500 }

export async function browse(kind: Directory, query: BrowseQuery) {
  try {
    if (query.q || query.page > 5) return await loadPage(kind, query)
    const name = `browse:${kind}:${query.platform}:${query.sort}:${query.page}`
    const { value, at } = await display(name, () => finishDatabaseWork(loadPage(kind, query)), policy)
    if (Date.now() - at < LIVE_MS) return value
    return { ...value, works: value.works.map((work) => ({ ...work, auction: undefined })) }
  } catch (error) {
    console.error("Directory unavailable", kind, {
      name: error instanceof Error ? error.name : "unknown",
      // Postgres codes tell a timeout (57014) from a full pool (53300).
      code: (error as { code?: unknown } | null)?.code,
    })
    return { works: [], total: 0, hasMore: false, unavailable: true }
  }
}
