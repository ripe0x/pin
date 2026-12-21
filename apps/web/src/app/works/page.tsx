import { Works } from "@/components/discovery/Browse"
import { browse } from "@/lib/browse-data"
import { parseBrowse, type Params } from "@/lib/browse"

export const metadata = { title: "Works" }
export const dynamic = "force-dynamic"

export default async function WorksPage({ searchParams }: { searchParams: Promise<Params> }) {
  const query = parseBrowse("works", await searchParams)
  const results = await browse("works", query)
  return <Works query={query} {...results} />
}
