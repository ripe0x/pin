import { arweaveToHttp, ipfsToHttp, SITE_TITLE, SITE_URL } from "@pin/shared"
import { artistMetadata, workCount } from "@/lib/artist-metadata"
import { shortAddress } from "@/lib/collection"
import { sql } from "@/lib/db"
import { display } from "@/lib/display-store"
import { readEnsIdentity } from "@/lib/ens-identity-store"
import { getCatalogFromIndexer } from "@/lib/indexer-queries"
import { storedArtworkSql } from "@/lib/record-preview-query"
import { storedArtistTokensSql } from "@/lib/browse-query"
import { previewDocument } from "@/lib/record-preview"

const address = /^0x[0-9a-f]{40}$/
const token = /^(0|[1-9]\d{0,77})$/

async function storedName(id: string) {
  return (await readEnsIdentity(id))?.ensName || shortAddress(id)
}

async function profile(id: string) {
  if (!sql) throw Error("No database")
  const [name, [row]] = await Promise.all([
    storedName(id),
    sql.unsafe(`WITH refs AS (${storedArtistTokensSql})
      SELECT count(*)::int AS total,
        EXISTS (SELECT 1 FROM fnd_collections_seed c WHERE c.creator = $1
          AND NOT EXISTS (SELECT 1 FROM refs WHERE contract = c.collection)) AS incomplete
      FROM refs`, [id]),
  ])
  // Unscanned Foundation contracts can add works on the interactive page.
  const meta = artistMetadata({
    id, name, empty: !row.total && !row.incomplete,
    description: row.incomplete ? "Art by " + name + " on PND" : workCount(row.total) + " by " + name,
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
  // Other sites keep what they read here for days. The last good answer beats
  // an error while the database is unavailable.
  const { value: row } = await display(`share:${contract}:${id}`, async () => {
    if (!sql) throw Error("No database")
    const [found] = await sql.unsafe(storedArtworkSql, [contract, id], { prepare: true })
    return found ?? null
  }, {
    freshMs: 5 * 60_000, staleMs: 60 * 60_000, waitMs: 2_000,
    // Anyone can ask for any id, so store "not found" only over an earlier copy.
    keep: (row, replaces) => row !== null || replaces,
  })
  if (!row) return unavailable(404)
  const path = "/" + contract + "/" + id
  const title = (row.name || "#" + id) + (row.artist ? " by " + (row.ens_name || shortAddress(row.artist)) : "")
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
