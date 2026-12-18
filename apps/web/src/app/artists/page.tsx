import { artistMetadata, directory } from "@/lib/artist-metadata"
import { Artists } from "@/components/discovery/Browse"
import { discovery } from "@/lib/discovery-data"

export const metadata = artistMetadata(directory)
export const dynamic = "force-dynamic"

export default async function ArtistsPage() {
  const { works } = await discovery(true)
  return <Artists works={works} />
}
