import { sql } from "@/lib/db"
import { notFound, redirect } from "next/navigation"
import { OwnerGate } from "@/components/studio/OwnerGate"
import { Editor, LocalDraftRecovery } from "@/components/artist-page/Editor"
import { getArtistGalleryPage, getArtistIdentity } from "@/lib/artist-queries"
import { limit } from "@/lib/artist-page"
import { presentation } from "@/lib/artist-presentation"

export const metadata = { title: "Artist page", robots: { index: false, follow: false } }

export default async function PageEditor({
  searchParams,
}: {
  searchParams: Promise<{ artist?: string; recover?: string }>
}) {
  const { artist, recover } = await searchParams
  if (artist === undefined) {
    if (recover === "1") return <LocalDraftRecovery />
    redirect("/studio")
  }
  if (typeof artist !== "string" || !/^0x[a-f0-9]{40}$/i.test(artist)) notFound()
  const address = artist.toLowerCase()
  if (!sql)
    return (
      <OwnerGate address={address} displayName={address.slice(0, 6) + "…" + address.slice(-4)}>
        <div className="px-8 py-16">
          The artist index is unavailable. Try again later.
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
      <Editor
        key={address}
        {...data}
        artistName={identity.displayName}
        hasMore={firstPage.hasMore}
        recover={recover === "1"}
      />
    </OwnerGate>
  )
}
