import "server-only"
import { cache } from "react"
import { sql } from "./db"
import { parseSelection, type Selection } from "./artist-page"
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
