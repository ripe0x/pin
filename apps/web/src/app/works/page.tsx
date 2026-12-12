import { Works } from "@/components/discovery/Browse"
import { discovery } from "@/lib/discovery-data"

export const metadata = { title: "All works" }
export const dynamic = "force-dynamic"

export default async function WorksPage() {
  const { works } = await discovery(true)
  return <Works works={works} />
}
