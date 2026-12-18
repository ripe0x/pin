import { artistMetadata, directory } from "@/lib/artist-metadata"
import { Artists } from "@/components/discovery/Browse"
import { browse } from "@/lib/browse-data"
import { parseBrowse, type Params } from "@/lib/browse"

export const metadata = artistMetadata(directory)
export const dynamic = "force-dynamic"

export default async function ArtistsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const query = parseBrowse("artists", await searchParams)
  const results = await browse("artists", query)
  return <Artists query={query} {...results} />
}
