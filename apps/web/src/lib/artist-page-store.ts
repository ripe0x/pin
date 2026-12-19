import "server-only"
import { cache } from "react"
import { sql } from "./db"
import { parseSelection, type Selection } from "./artist-page"
import { getDisplayMedia } from "./display-media"
import type { PageChange } from "./artist-page-signature"

export const readArtistPage = cache(async (address: string) => {
  const disabled = { selection: null, revision: 0, enabled: false }
  if (!sql) return disabled
  try {
    const [row] =
      await sql`SELECT revision, selection FROM public.artist_pages WHERE address = ${address.toLowerCase()}`
    return {
      selection: row?.selection ? parseSelection(row.selection) : null,
      revision: Number(row?.revision ?? 0),
      enabled: true,
    }
  } catch {
    return disabled
  }
})

// Compare and swap on the signed revision, including first publication.
// UPDATE cannot insert a missing row with an arbitrary starting revision.
export async function saveArtistPage({ address, selection, revision }: PageChange) {
  if (!sql) throw Error("Page storage unavailable")
  const payload = selection === null ? null : JSON.stringify(selection)
  const result =
    revision === 0
      ? await sql`INSERT INTO public.artist_pages (address, revision, selection)
        VALUES (${address}, 1, ${payload}::text::jsonb)
        ON CONFLICT DO NOTHING RETURNING revision`
      : await sql`UPDATE public.artist_pages SET selection = ${payload}::text::jsonb,
        revision = revision + 1, updated_at = now()
        WHERE address = ${address} AND revision = ${revision} RETURNING revision`
  return result.length > 0
}

export async function publishedArtists() {
  if (!sql) return []
  try {
    // Pick a cover in the artist's order without fetching up to 2,400
    // original media documents into the home page.
    const rows = await sql<
      { address: string; selection: Selection; contract: string; token_id: string; name: string }[]
    >`
      SELECT p.address,p.selection,cover.contract,cover.token_id,cover.name
      FROM (SELECT address,selection FROM public.artist_pages WHERE selection IS NOT NULL
        ORDER BY updated_at DESC LIMIT 100) p
      CROSS JOIN LATERAL (
        SELECT m.contract,m.token_id,m.name FROM jsonb_array_elements(p.selection->'items') WITH ORDINALITY s(item,position)
        JOIN token_metadata m ON m.contract=split_part(s.item->>'id',':',1)
          AND m.token_id=split_part(s.item->>'id',':',2)
        WHERE NOT coalesce(m.burned,false) AND
          (m.image_url ~* '^(https://|ipfs://|ar://|data:image/)' OR
           (nullif(m.image_url,'') IS NULL AND m.animation_url ~* '^(https://|ipfs://|ar://)'))
        ORDER BY s.position LIMIT 1
      ) cover`
    const media = await getDisplayMedia(
      rows.map((row) => ({ contract: row.contract, tokenId: row.token_id })),
    )
    return rows.flatMap(({ address, selection, contract, token_id: tokenId, name: title }) => {
      const { name, items } = parseSelection(selection)
      const id = contract + ":" + tokenId
      const display = media.get(id)
      if (!display || display.kind === "none") return []
      const poster = display.kind === "video" && display.poster
      return [
        {
          address,
          name,
          title: title || "#" + tokenId,
          image: poster || display.src,
          thumbnailKey: display.thumbnailKey,
          video: display.kind === "video" && !poster,
          note: items.find((w) => w.id === id)?.text,
          href: `/${contract}/${tokenId}`,
        },
      ]
    })
  } catch {
    return []
  }
}
