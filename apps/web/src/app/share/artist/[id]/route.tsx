import { ImageResponse } from "next/og"
import sharp from "sharp"
import thumbnails from "../solitude-thumbnails.json"
import { SITE_URL } from "@pin/shared"
import { readBounded } from "@pnd/media/node"
import { indexedArtistTokensSql } from "@/lib/onchain-discovery"
import { withTimeout } from "@/lib/indexer-queries"
import { artistGrid, cardHeight, cardWidth, maxArtWidth, maxWorks } from "@/lib/artist-grid"
import { cardWorks, isThumbnail, type CardWork } from "@/lib/artist-card-works"
import { requestMissing } from "@/lib/media-delivery"
import { directory } from "@/lib/artist-metadata"
import { Logo } from "@/components/Logo"
import { readArtistPage } from "@/lib/artist-page-store"
import { editorialPage } from "@/lib/artist-presentation"
import { shortAddress } from "@/lib/collection"
import { sql } from "@/lib/db"
import { readEnsIdentity } from "@/lib/ens-identity-store"

const background = "#181916"
const editorialThumbnails = new Map(Object.entries(thumbnails))
const anton = editorialPage("anton-dubrovin")
const hero = SITE_URL + "/homage/article/01_hero_grid.gif"
type Card = { name: string; covers: string[]; pending?: boolean }

async function profile(id: string): Promise<Card> {
  if (id === directory.id) {
    return { name: directory.name, covers: [hero] }
  }
  if (id === "anton-dubrovin" || !sql) {
    const page = id === "anton-dubrovin" ? anton : editorialPage(id)
    if (page.items.length) {
      return { name: page.name, covers: page.items.slice(0, maxWorks).map(item => item.img) }
    }
  }

  const artist = await withTimeout(() => Promise.all([readEnsIdentity(id), readArtistPage(id)]), 2000)
  if (!artist) return { name: shortAddress(id), covers: [] }
  const [identity, { selection, enabled }] = artist
  const name = selection?.name || identity?.ensName || shortAddress(id)
  if (!enabled) return { name, covers: [] }
  const result = await withTimeout(() => coversFor(id, selection?.items.map(item => item.id)), 2000)
  return { name, covers: result?.covers ?? [], pending: result?.pending }
}

async function coversFor(id: string, selected?: string[]) {
  if (!sql) return
  // Keep token lists in Postgres. A published order can include older work.
  const rows = await sql.unsafe<CardWork[]>(`
    WITH refs AS (
      ${indexedArtistTokensSql}
      UNION ALL
      SELECT '0x3b3ee1931dc30c1957379fac9aba94d1c48a5405', token_id, 'fnd-shared',
             mint_block, mint_log_index
      FROM fnd_shared_mints_seed WHERE creator = $1
    ), candidates AS (
      SELECT DISTINCT r.contract, r.token_id, r.mint_block, r.mint_log_index,
             array_position($2::text[], r.contract || ':' || r.token_id) AS position,
             coalesce(d.thumbnail_url, d.poster_url) AS url
      FROM refs r
      LEFT JOIN token_owners o USING (contract, token_id)
      JOIN token_metadata m USING (contract, token_id)
      LEFT JOIN token_media_delivery d USING (contract, token_id)
      WHERE o.owner IS DISTINCT FROM '0x0000000000000000000000000000000000000000'
        AND NOT coalesce(m.burned, false)
        AND ($2::text[] IS NULL OR r.contract || ':' || r.token_id = ANY($2::text[]))
        AND ((d.contract IS NULL AND (coalesce(nullif(m.image_url, ''), nullif(m.animation_url, '')) IS NOT NULL))
          OR (d.status = 'ready' AND d.source_url = coalesce(nullif(m.image_url, ''), nullif(m.animation_url, ''))))
    ), collections AS (
      -- Sample different periods of the artist's catalog. Several recent
      -- contracts can be releases of the same series.
      SELECT contract, ntile($3::int) OVER (ORDER BY max(mint_block) DESC, contract) AS period
      FROM candidates GROUP BY contract
    ), ranked AS (
      SELECT *, row_number() OVER (
        PARTITION BY contract ORDER BY position, url IS NULL, mint_block DESC, mint_log_index DESC, token_id
      ) AS turn
      FROM candidates JOIN collections USING (contract)
    ), spread AS (
      SELECT *, row_number() OVER (
        PARTITION BY period ORDER BY turn, url IS NULL, mint_block DESC, mint_log_index DESC, contract, token_id
      ) AS pick
      FROM ranked
    )
    SELECT contract, token_id AS "tokenId", url FROM spread
    WHERE position IS NOT NULL OR url IS NOT NULL OR pick = 1
    ORDER BY position, turn, pick, period LIMIT 24
  `, [id, selected ?? null, maxWorks])
  const { covers, missing } = cardWorks(rows)
  if (missing.length) await requestMissing(missing)
  return { covers, pending: missing.length > 0 }
}

async function artworkBytes(url: string) {
  const preview = editorialThumbnails.get(url)
  if (preview) return Buffer.from(preview, "base64")

  // Only fetch PND derivatives and the fixed directory image, never token URIs.
  const derivative = isThumbnail(url)
  if (!derivative && url !== hero) return
  const res = await fetch(url, {
    signal: AbortSignal.timeout(3500), redirect: "error", cache: "no-store",
  })
  if (!res.ok) return
  return readBounded(res, (derivative ? 2 : 8) * 1024 * 1024)
}

async function artwork(url: string) {
  const bytes = await artworkBytes(url)
  if (!bytes) return
  const { data, info } = await sharp(bytes, { limitInputPixels: 20_000_000 })
    .rotate().resize(maxArtWidth, cardHeight, { fit: "inside" })
    .flatten({ background: "#2b2c29" }).raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height, channels: info.channels }
}

type Artwork = NonNullable<Awaited<ReturnType<typeof artwork>>>

// Rasterize to the exact tile boundaries. SVG cover scaling can leave a
// one-pixel seam on fractional aspect ratios, even at integer coordinates.
async function gallery(art: Artwork[]) {
  const { width, tiles } = artistGrid(art)
  if (!tiles.length) return { width: 0, src: null }
  const layers = await Promise.all(tiles.map(async (tile, i) => {
    const { data, ...raw } = art[i]
    const source = sharp(data, { raw })
    const cover = source.clone().resize(tile.width, tile.height)
    if (tile.fit === "contain") {
      const { data: input, info } = await source.resize(tile.width, tile.height, { fit: "inside" })
        .raw().toBuffer({ resolveWithObject: true })
      cover.blur(18).modulate({ brightness: 0.55 }).composite([{ input, raw: info }])
    }
    const { data: input, info } = await cover.raw().toBuffer({ resolveWithObject: true })
    return { input, raw: info, top: tile.top, left: tile.left }
  }))
  const panel = await sharp({ create: { width, height: cardHeight, channels: 3, background } })
    .composite(layers).png().toBuffer()
  return { width, src: "data:image/png;base64," + panel.toString("base64") }
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (id !== directory.id && id !== "anton-dubrovin" && !/^0x[a-f0-9]{40}$/.test(id)) {
    return new Response(null, { status: 404 })
  }
  const card: Card = await profile(id)
  const images = await Promise.all(card.covers.map(url => artwork(url).catch(() => undefined)))
  const art = images.filter(image => image !== undefined)
  const grid = await gallery(art)
  const panel = cardWidth - grid.width
  const complete = !card.pending && art.length > 0 && art.length === card.covers.length
  const name = Array.from(card.name).slice(0, 54).join("")
  const base = name.length > 27 ? 42 : name.length > 15 ? 56 : name.length > 10 ? 68 : 88
  const size = Math.max(38, Math.round(base * Math.min(1, (panel - 96) / 470)))
  return new ImageResponse(
    <div style={{
      display: "flex", alignItems: "center", width: "100%", height: "100%",
      background, color: "#f9f9f6",
    }}>
      <div style={{
        display: "flex", flexDirection: "column", justifyContent: "space-between",
        width: panel, height: "100%", padding: "56px 42px 56px 54px", overflow: "hidden",
      }}>
        <Logo width={118} height={38} />
        <div style={{
          display: "flex", fontWeight: 400, fontSize: size, letterSpacing: -size * 0.045,
          lineHeight: 1.1, wordBreak: "break-word",
        }}>{name}</div>
        <div style={{ display: "flex", fontWeight: 400, fontSize: 24, color: "#b8b9b2" }}>
          {id === directory.id ? "pnd.fyi/artists" : "pnd.fyi"}
        </div>
      </div>
      {grid.src && <img src={grid.src} width={grid.width} height={cardHeight} alt="" />}
    </div>,
    {
      width: cardWidth, height: cardHeight,
      headers: {
        "Cache-Control": complete ? "public, max-age=300, s-maxage=86400" : "public, max-age=60, s-maxage=600",
        "Netlify-CDN-Cache-Control": complete
          ? "public, durable, s-maxage=86400, stale-while-revalidate=3600"
          : "public, durable, s-maxage=600",
        "Netlify-Vary": "query=v",
      },
    },
  )
}
