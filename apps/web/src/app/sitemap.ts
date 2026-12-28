import type { MetadataRoute } from "next"
import { SITE_URL } from "@pin/shared"
import manifest from "@/lib/docs/manifest.json"
import { listedArtists } from "@/lib/browse-data"
import { getCollectionAddressesFromIndexer } from "@/lib/indexer-queries"
import { MINT_COLLECTIONS } from "@/lib/mint-collections"
import { pgCache } from "@/lib/pg-cache"

// Built on request, so a database outage during a deploy can't publish a
// sitemap without artists. The queries are cached for a day.
export const dynamic = "force-dynamic"

const PAGES = [
  "", "/works", "/artists", "/collections", "/auctions", "/collections/homage", "/about",
  "/sites", "/catalog", "/preserve", "/muri", "/delist", "/dependency", "/guides", "/guides/delist",
  "/log", "/archive/singularity",
]

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [artists, surfaces] = await Promise.all([
    pgCache("sitemap-artists", 86400, listedArtists).catch(() => []),
    getCollectionAddressesFromIndexer(500).catch(() => null),
  ])
  return [
    ...PAGES,
    ...manifest.groups.flatMap((g) => g.sections.flatMap((s) => s.items.map((i) => i.path))),
    ...MINT_COLLECTIONS.filter((c) => !c.customLayout).map((c) => `/mint/${c.slug}`),
    ...(surfaces ?? []).map((address) => `/collections/${address}`),
    ...artists.map((address) => `/artist/${address}`),
  ].map((path) => ({ url: SITE_URL + path }))
}
