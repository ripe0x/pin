import { arweaveToHttp, ipfsToHttp, SITE_TITLE, SITE_URL } from "@pin/shared"
import { artistMetadata, workCount } from "@/lib/artist-metadata"
import { readArtistPage } from "@/lib/artist-page-store"
import { shortAddress } from "@/lib/collection"
import { sql } from "@/lib/db"
import { readEnsIdentity } from "@/lib/ens-identity-store"
import { getCatalogFromIndexer } from "@/lib/indexer-queries"
import { INDEXER_SCHEMA } from "@/lib/indexer-schema"
import { storedArtistTokensSql } from "@/lib/onchain-discovery"
import { previewDocument } from "@/lib/record-preview"

const address = /^0x[0-9a-f]{40}$/
const token = /^(0|[1-9]\d{0,77})$/
const zero = "0x0000000000000000000000000000000000000000"

async function storedName(id: string) {
  return (await readEnsIdentity(id))?.ensName || shortAddress(id)
}

async function profile(id: string) {
  if (!sql) throw Error("No database")
  const [stored, identity, [row]] = await Promise.all([
    readArtistPage(id), storedName(id),
    sql.unsafe(`WITH refs AS (${storedArtistTokensSql})
      SELECT count(DISTINCT (r.contract, r.token_id))::int AS total,
        EXISTS (SELECT 1 FROM fnd_collections_seed c WHERE c.creator = $1
          AND NOT EXISTS (SELECT 1 FROM refs WHERE contract = c.collection)) AS incomplete
      FROM refs r LEFT JOIN token_owners o USING (contract, token_id)
      LEFT JOIN token_metadata m USING (contract, token_id)
      WHERE o.owner IS DISTINCT FROM $2 AND NOT coalesce(m.burned, false)`, [id, zero]),
  ])
  if (!stored.enabled) throw Error("Artist storage unavailable")
  const name = stored.selection?.name || identity
  // Unscanned Foundation contracts can add works on the interactive page.
  const summary = row.incomplete ? "Art by " + name + " on PND" : workCount(row.total) + " by " + name
  const meta = artistMetadata({
    id, name, revision: stored.revision, empty: !row.total && !row.incomplete,
    description: stored.selection?.statement || summary,
  })
  return previewDocument(meta.openGraph, !!meta.robots)
}

async function catalog(id: string) {
  const [record, name] = await Promise.all([getCatalogFromIndexer(id), storedName(id)])
  if (!record) throw Error("Catalog unavailable")
  const total = record.contracts.length + record.tokens.length + record.tokenRanges.length
  return previewDocument({
    title: name + " · Catalog | " + SITE_TITLE, type: "website", url: SITE_URL + "/catalog/" + id,
    description: `Public catalog for ${name}. ${total} ${total === 1 ? "entry" : "entries"} across contracts, tokens, and ranges.`,
  }, !total)
}

async function artwork(contract: string, id: string) {
  if (!sql) throw Error("No database")
  // Bound data crossing the DB connection even for multi-megabyte inline works.
  const [row] = await sql.unsafe(`
    SELECT m.contract IS NOT NULL OR o.contract IS NOT NULL AS known,
      left(m.name, 256) AS name, left(m.description, 1024) AS description,
      CASE WHEN m.image_url LIKE 'data:%' THEN 'inline'
           WHEN length(m.image_url) <= 2048 THEN m.image_url END AS image,
      coalesce(
        (SELECT artist FROM artist_tokens WHERE contract = $1 AND token_id = $2 LIMIT 1),
        (SELECT creator FROM ${INDEXER_SCHEMA}.fnd_artist_tokens WHERE contract = $1 AND token_id = $2::text::numeric LIMIT 1),
        (SELECT creator FROM ${INDEXER_SCHEMA}.srv2_artist_tokens WHERE contract = $1 AND token_id = $2::text::numeric LIMIT 1),
        (SELECT creator FROM fnd_shared_mints_seed WHERE $1 = '0x3b3ee1931dc30c1957379fac9aba94d1c48a5405' AND token_id = $2)
      ) AS creator
    FROM (VALUES ($1::text, $2::text)) ref(contract, token_id)
    LEFT JOIN token_metadata m USING (contract, token_id)
    LEFT JOIN token_owners o USING (contract, token_id)
    WHERE NOT coalesce(m.burned, false) AND o.owner IS DISTINCT FROM $3`, [contract, id, zero])
  if (!row || (!row.known && !row.creator)) return unavailable(404)
  const path = "/" + contract + "/" + id
  const title = (row.name || "#" + id) + (row.creator ? " by " + await storedName(row.creator) : "")
  const url = row.image === "inline" ? SITE_URL + "/api/media/token" + path
    : row.image && ipfsToHttp(arweaveToHttp(row.image))
  return previewDocument({
    title: title + " | " + SITE_TITLE, type: "website", url: SITE_URL + path,
    description: row.description || title,
    images: url && /^https:\/\//i.test(url) ? [{ url, alt: title }] : [],
  })
}

function unavailable(status: number) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } })
}

// Only stored public fields belong here. Never start a live auction, wallet,
// token enrichment, or thumbnail lookup to answer a crawler request.
export async function GET(_request: Request, { params }: { params: Promise<{ section: string; id: string }> }) {
  const { section, id } = await params
  try {
    if (section === "artist" && address.test(id)) return await profile(id)
    if (section === "catalog" && address.test(id)) return await catalog(id)
    if (address.test(section) && token.test(id)) return await artwork(section, id)
    return unavailable(404)
  } catch {
    return unavailable(503)
  }
}
