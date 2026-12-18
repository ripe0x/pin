import { sql } from "@/lib/db"
import { notFound } from "next/navigation"
import { OwnerGate } from "@/components/studio/OwnerGate"
import { Editor } from "@/components/artist-page/Editor"
import { getArtistGalleryPage, getArtistIdentity } from "@/lib/artist-queries"
import { emptyPage, limit } from "@/lib/artist-page"
import { editorialPage, presentation } from "@/lib/artist-presentation"
import { sampleArtist } from "@/components/sites/StudioArt"

export const metadata = { title: "Artist page", robots: { index: false, follow: false } }

export default async function PageEditor({
  searchParams,
}: {
  searchParams: Promise<{ artist?: string; example?: string }>
}) {
  const { artist, example } = await searchParams
  if (artist === undefined && example === "1")
    return <Editor key="example" page={editorialPage(sampleArtist)} example />
  if (artist === undefined) return <Editor key="local" page={emptyPage()} />
  if (typeof artist !== "string" || !/^0x[a-f0-9]{40}$/i.test(artist)) notFound()
  const address = artist.toLowerCase()
  if (!sql)
    return (
      <OwnerGate address={address} displayName={address.slice(0, 6) + "…" + address.slice(-4)}>
        <div className="px-8 py-16">
          The artist index is unavailable.{" "}
          <a className="underline" href="/studio/page-editor">
            Build a local gallery
          </a>
        </div>
      </OwnerGate>
    )
  const [identity, firstPage] = await Promise.all([
    getArtistIdentity(address),
    getArtistGalleryPage(address, 0, limit),
  ])
  const data = await presentation(address, identity.displayName, firstPage.tokens, true)
  return (
    <OwnerGate address={address} displayName={identity.displayName}>
      <Editor key={address} {...data} hasMore={firstPage.hasMore} />
    </OwnerGate>
  )
}
