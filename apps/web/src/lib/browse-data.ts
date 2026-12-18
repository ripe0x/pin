import "server-only"
import { unstable_cache } from "next/cache"
import { formatEther } from "viem"
import { sql } from "./db"
import { INDEXER_SCHEMA } from "./indexer-schema"
import { pageSize, type BrowseQuery, type Directory } from "./browse"
import { browseStatement, type BrowseRow } from "./browse-query"
import { preview, profile, type GalleryWork } from "./discovery"
import { getDisplayMedia } from "./display-media"
import { images, solitudeArtist, solitudeToken } from "./solitude-gallery"

async function loadPage(kind: Directory, query: BrowseQuery) {
  if (!sql || process.env.INDEXER_DISABLED === "1") throw Error("Index unavailable")
  const { text, values } = browseStatement(kind, query)
  const rows = await sql.unsafe<BrowseRow[]>(text, values)
  const media = await getDisplayMedia(rows.flatMap(({ contract, token_id }) =>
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
    const art = preview(media.get(`${contract}:${id}`))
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
const firstPages = unstable_cache(loadPage, ["browse-v1", INDEXER_SCHEMA], { revalidate: 30 })

export async function browse(kind: Directory, query: BrowseQuery) {
  try {
    const load = !query.q && query.page <= 5 ? firstPages : loadPage
    return await load(kind, { ...query, view: "wall" })
  } catch (error) {
    console.error("Directory unavailable", kind, error instanceof Error ? error.name : "unknown")
    return { works: [], total: 0, hasMore: false, unavailable: true }
  }
}
