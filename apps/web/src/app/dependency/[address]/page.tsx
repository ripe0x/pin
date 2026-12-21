import { redirect } from "next/navigation"

// Keep shared lookups working without maintaining a second inventory.
export default async function DependencyResultPage({
  params,
}: {
  params: Promise<{ address: string }>
}) {
  const { address } = await params
  if (!/^0x[0-9a-f]{40}$/i.test(address) && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(address)) {
    redirect("/dependency")
  }
  redirect(`/studio/${encodeURIComponent(address.toLowerCase())}`)
}
