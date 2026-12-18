import { ImageResponse } from "next/og"
import sharp from "sharp"
import { SITE_URL } from "@pin/shared"
import { readBounded } from "@pnd/media/node"
import { indexedArtistTokensSql } from "@/lib/onchain-discovery"
import { withTimeout } from "@/lib/indexer-queries"
import { artistGrid, cardHeight, cardWidth, maxArtWidth, maxWorks } from "@/lib/artist-grid"
import { directory } from "@/lib/artist-metadata"
import { Logo } from "@/components/Logo"
import { readArtistPage } from "@/lib/artist-page-store"
import { editorialPage } from "@/lib/artist-presentation"
import { shortAddress } from "@/lib/collection"
import { sql } from "@/lib/db"
import { readEnsIdentity } from "@/lib/ens-identity-store"

const background = "#181916"
const anton = editorialPage("anton-dubrovin")
const hero = SITE_URL + "/homage/article/01_hero_grid.gif"
const thumbnail = /^https:\/\/pnd\.fyi\/cdn\/media-cache\/v1\/[a-f0-9]{2}\/[a-f0-9]{64}\.webp$/
type Card = { name: string; covers: string[] }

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
  const covers = await withTimeout(() => coversFor(id, selection?.items.map(item => item.id)), 2000)
  return { name, covers: covers ?? [] }
}

async function coversFor(id: string, selected?: string[]) {
  if (!sql) return
  // Keep token lists in Postgres. A published order can include older work.
  const rows = await sql.unsafe<{ url: string }[]>(`
    WITH refs AS (
      ${indexedArtistTokensSql}
      UNION ALL
      SELECT '0x3b3ee1931dc30c1957379fac9aba94d1c48a5405', token_id, 'fnd-shared',
             mint_block, mint_log_index
      FROM fnd_shared_mints_seed WHERE creator = $1
    ), candidates AS (
      SELECT DISTINCT r.contract, r.token_id, r.mint_block, r.mint_log_index,
             array_position($2::text[], r.contract || ':' || r.token_id) AS position
      FROM refs r
      LEFT JOIN token_owners o USING (contract, token_id)
      LEFT JOIN token_metadata m USING (contract, token_id)
      WHERE o.owner IS DISTINCT FROM '0x0000000000000000000000000000000000000000'
        AND NOT coalesce(m.burned, false)
        AND ($2::text[] IS NULL OR r.contract || ':' || r.token_id = ANY($2::text[]))
      ORDER BY position, r.mint_block DESC, r.mint_log_index DESC, r.contract, r.token_id LIMIT 24
    )
    SELECT coalesce(d.thumbnail_url, d.poster_url) AS url
    FROM candidates c
    JOIN token_media_delivery d USING (contract, token_id)
    JOIN token_metadata m USING (contract, token_id)
    WHERE d.status = 'ready'
      AND d.source_url = coalesce(nullif(m.image_url, ''), nullif(m.animation_url, ''))
    ORDER BY c.position, c.mint_block DESC, c.mint_log_index DESC, c.contract, c.token_id
  `, [id, selected ?? null])
  const urls = rows.map(row => row.url).filter(url => thumbnail.test(url))
  return [...new Set(urls)].slice(0, maxWorks)
}

// Only fetch PND derivatives and fixed editorial images, never token URIs.
async function artwork(url: string) {
  const derivative = thumbnail.test(url)
  const editorial = !derivative && anton.items.slice(0, maxWorks).some(item => item.img === url)
  if (!derivative && !editorial && url !== hero) return
  const res = await fetch(url, {
    signal: AbortSignal.timeout(3500), redirect: editorial ? "follow" : "error", cache: "no-store",
  })
  if (!res.ok) return
  const bytes = await readBounded(res, (derivative ? 2 : 8) * 1024 * 1024)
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
  const complete = art.length > 0 && art.length === card.covers.length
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
