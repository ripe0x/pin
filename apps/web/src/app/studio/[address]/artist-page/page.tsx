import { notFound, redirect } from "next/navigation"

export default async function EditArtist({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params
  if (!/^0x[a-f0-9]{40}$/i.test(address)) notFound()
  redirect(`/studio/page-editor?artist=${address.toLowerCase()}`)
}
