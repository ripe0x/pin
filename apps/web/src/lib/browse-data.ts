import "server-only"
import { unstable_cache } from "next/cache"
import { formatEther } from "viem"
import { finishDatabaseWork, sql } from "./db"
import { INDEXER_SCHEMA } from "./indexer-schema"
import { pageSize, type BrowseQuery, type Directory } from "./browse"
import { browseStatement, directoryStatement, listedArtistsStatement, type BrowseRow } from "./browse-query"
import { preview, profile, type GalleryWork } from "./discovery"
import { chooseDisplayMedia } from "./display-media"
import { getMediaDeliveries } from "./media-delivery"
import { images, solitudeArtist, solitudeToken } from "./solitude-gallery"

// The worker rebuilds works_directory every few minutes. If it is missing
// (migration not applied), stale, or built from another indexer schema, use
// the live query instead. The answer is reused briefly per instance.
const maxDirectoryAge = 30 * 60
let directoryCheck: { fresh: Promise<boolean>; expires: number } | undefined

function directoryIsFresh() {
  if (!directoryCheck || directoryCheck.expires < Date.now()) {
    directoryCheck = { fresh: checkDirectory(), expires: Date.now() + 60_000 }
  }
  return directoryCheck.fresh
}

async function checkDirectory() {
  if (!sql) return false
  try {
    const rows = await sql<{ fresh: boolean }[]>`
      SELECT indexer_schema = ${INDEXER_SCHEMA}
        AND refreshed_at > now() - make_interval(secs => ${maxDirectoryAge}) AS fresh
      FROM works_directory_state`
    return rows[0]?.fresh === true
  } catch {
    return false
  }
}

/** Every artist in the /artists directory, for the sitemap. */
export async function listedArtists(): Promise<string[]> {
  if (!sql || process.env.INDEXER_DISABLED === "1") return []
  const rows = await sql.unsafe<{ artist: string }[]>(listedArtistsStatement.text, listedArtistsStatement.values)
  return rows.map((row) => row.artist)
}

async function loadPage(kind: Directory, query: BrowseQuery) {
  if (!sql || process.env.INDEXER_DISABLED === "1") throw Error("Index unavailable")
  const { text, values } = kind === "works" && await directoryIsFresh()
    ? directoryStatement(query)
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

// Cache frequently shared pages, never arbitrary searches, failed queries, or every deep link.
const firstPages = unstable_cache(
  (kind: Directory, query: BrowseQuery) => finishDatabaseWork(loadPage(kind, query)),
  ["browse-v6", INDEXER_SCHEMA],
  { revalidate: 30 },
)

export async function browse(kind: Directory, query: BrowseQuery) {
  try {
    const load = !query.q && query.page <= 5 ? firstPages : loadPage
    return await load(kind, query)
  } catch (error) {
    console.error("Directory unavailable", kind, {
      name: error instanceof Error ? error.name : "unknown",
      // Postgres codes tell a timeout (57014) from a full pool (53300).
      code: (error as { code?: unknown } | null)?.code,
    })
    return { works: [], total: 0, hasMore: false, unavailable: true }
  }
}
