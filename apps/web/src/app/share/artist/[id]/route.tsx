import { ImageResponse } from "next/og"
import sharp from "sharp"
import { SITE_URL } from "@pin/shared"
import { readBounded } from "@pnd/media/node"
import { discoverArtistTokenRefs } from "@/lib/onchain-discovery"
import { withTimeout } from "@/lib/indexer-queries"
import { directory, workCount } from "@/lib/artist-metadata"
import { tokenKey } from "@/lib/artist-page"
import { readArtistPage } from "@/lib/artist-page-store"
import { editorialPage } from "@/lib/artist-presentation"
import { shortAddress } from "@/lib/collection"
import { sql } from "@/lib/db"
import { readEnsIdentity } from "@/lib/ens-identity-store"

type Card = { name: string; subtitle: string; cover?: string }

async function profile(id: string): Promise<Card> {
  if (id === directory.id) {
    return { name: directory.name, subtitle: "pnd.fyi/artists", cover: SITE_URL + "/homage/article/01_hero_grid.gif" }
  }
  if (id === "anton-dubrovin" || !sql) {
    const page = editorialPage(id)
    if (page.items.length) {
      return { name: page.name, subtitle: workCount(page.items.length), cover: page.items[0].img }
    }
  }

  // A card request reads only the index. Never hydrate the gallery or run an auction scan.
  const [identity, refs, { selection }] = await Promise.all([
    readEnsIdentity(id), discoverArtistTokenRefs(id, { indexOnly: true }), readArtistPage(id),
  ])
  const name = selection?.name || identity?.ensName || shortAddress(id)
  const card = { name, subtitle: refs.length ? workCount(refs.length) + " indexed" : "Artist on PND" }
  if (!sql || !refs.length) return card

  // Respect a published selection even if the artist's newest work isn't in it.
  const byId = new Map(refs.map(ref => [tokenKey(ref), ref]))
  const works = selection
    ? selection.items.flatMap(item => byId.get(item.id) ?? [])
    : refs.slice(0, 24)
  const [cover] = await sql<{ url: string }[]>`
    SELECT coalesce(d.thumbnail_url, d.poster_url) AS url
    FROM unnest(${works.map(w => w.contract.toLowerCase())}::text[], ${works.map(w => w.tokenId)}::text[])
      WITH ORDINALITY AS w(contract, token_id, position)
    JOIN token_media_delivery d USING (contract, token_id)
    JOIN token_metadata m USING (contract, token_id)
    WHERE d.status = 'ready' AND NOT m.burned
      AND d.source_url = coalesce(nullif(m.image_url, ''), nullif(m.animation_url, ''))
    ORDER BY w.position LIMIT 1
  `.catch(() => [])
  return { ...card, cover: cover?.url }
}

// Only fetch PND derivatives and the two fixed editorial sources. Never fetch
// an arbitrary token URI, profile link, or URL supplied in the request.
async function artwork(url?: string) {
  if (!url) return
  const editorial = url === editorialPage("anton-dubrovin").items[0]?.img
  if (!editorial && url !== SITE_URL + "/homage/article/01_hero_grid.gif" &&
      !/^https:\/\/pnd\.fyi\/cdn\/media-cache\/v1\/[a-f0-9]{2}\/[a-f0-9]{64}\.webp$/.test(url)) return
  const res = await fetch(url, {
    signal: AbortSignal.timeout(3500), redirect: editorial ? "follow" : "error", cache: "no-store",
  })
  if (!res.ok) return
  const bytes = await readBounded(res, 8 * 1024 * 1024)
  const { data, info } = await sharp(bytes, { limitInputPixels: 20_000_000 })
    .resize(580, 534, { fit: "inside" }).png().toBuffer({ resolveWithObject: true })
  return { src: "data:image/png;base64," + data.toString("base64"), width: info.width, height: info.height }
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (id !== directory.id && id !== "anton-dubrovin" && !/^0x[a-f0-9]{40}$/.test(id)) {
    return new Response(null, { status: 404 })
  }
  const card: Card = await withTimeout(() => profile(id), 2500) ?? {
    name: shortAddress(id), subtitle: "Artist on PND",
  }
  const art = await artwork(card.cover).catch(() => undefined)
  const name = Array.from(card.name).slice(0, 54).join("")
  const size = name.length > 27 ? 42 : name.length > 15 ? 56 : name.length > 10 ? 68 : 88
  return new ImageResponse(
    <div style={{
      display: "flex", alignItems: "center", width: "100%", height: "100%",
      background: "#f9f9f6", color: "#181916", padding: "48px 54px",
    }}>
      <div style={{
        display: "flex", flexDirection: "column", justifyContent: "space-between",
        width: art ? 490 : "100%", height: "100%", padding: "8px 0",
      }}>
        <div style={{ display: "flex", fontSize: 36, fontWeight: 700, letterSpacing: -2 }}>PND</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{
            display: "flex", fontWeight: 700, fontSize: size, letterSpacing: -size * 0.045,
            lineHeight: 1.1, wordBreak: "break-word",
          }}>{name}</div>
          <div style={{ display: "flex", fontSize: 30, color: "#585850" }}>{card.subtitle}</div>
        </div>
        <div style={{ display: "flex", fontSize: 24 }}>{id === directory.id ? "Artist directory" : "pnd.fyi"}</div>
      </div>
      {art && <div style={{ display: "flex", width: 602, justifyContent: "center" }}>
        <img alt="" {...art} />
      </div>}
    </div>,
    {
      width: 1200, height: 630,
      headers: { "Cache-Control": art ? "public, max-age=300, s-maxage=3600" : "public, max-age=60" },
    },
  )
}
