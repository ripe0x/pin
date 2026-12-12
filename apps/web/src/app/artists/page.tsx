import { Artists } from "@/components/discovery/Browse"
import { discovery } from "@/lib/discovery-data"

export const metadata = { title: "Artists" }
export const dynamic = "force-dynamic"

export default async function ArtistsPage() {
  const { works } = await discovery(true)
  return <Artists works={works} />
}
