import { notFound, redirect } from "next/navigation"

export default async function Page({ params, searchParams }: {
  params: Promise<{ address: string }>
  searchParams: Promise<{ collection?: string }>
}) {
  const { address } = await params
  if (!/^0x[a-f0-9]{40}$/i.test(address)) notFound()
  const { collection } = await searchParams
  const query = new URLSearchParams({ section: "mint-gate" })
  if (typeof collection === "string") query.set("collection", collection)
  redirect(`/studio/${address.toLowerCase()}/collections?${query}`)
}
