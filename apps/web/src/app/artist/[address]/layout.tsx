import type { ReactNode } from "react"
import { notFound } from "next/navigation"
import { resolveArtistParam } from "@/lib/artist-param"
import { editorialPage } from "@/lib/artist-presentation"
import { sql } from "@/lib/db"

// loading.tsx starts the response before the page runs, which fixes its status
// at 200. This layout sits above it, so an unknown name can still return 404.
export default async function ArtistLayout({ children, params }: {
  children: ReactNode
  params: Promise<{ address: string }>
}) {
  const { address } = await params
  const editorial = (!sql || address === "anton-dubrovin") && editorialPage(address).items.length > 0
  if (!editorial && !(await resolveArtistParam(address))) notFound()
  return children
}
