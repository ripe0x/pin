import Link from "next/link"
import { notFound } from "next/navigation"
import { sampleArtist } from "@/components/sites/StudioArt"
import { getArtistGalleryPage } from "@/lib/artist-queries"
import { limit, selected } from "@/lib/artist-page"
import { editorialPage, presentation } from "@/lib/artist-presentation"
import { shortAddress } from "@/lib/collection"
import { sql } from "@/lib/db"
import { ServicesReport } from "./ServicesReport"
import styles from "./files.module.css"

export const metadata = {
  title: "Files and services",
  robots: { index: false, follow: false },
}

async function loadReport(address: string, sample: boolean) {
  if (sample) return editorialPage(address)
  const { tokens } = await getArtistGalleryPage(address, 0, limit)
  const result = await presentation(address, shortAddress(address), tokens)
  return result.page
}

export default async function FilesPage({
  searchParams,
}: {
  searchParams: Promise<{ artist?: string }>
}) {
  const { artist = sampleArtist } = await searchParams
  if (typeof artist !== "string" || !/^0x[a-f0-9]{40}$/i.test(artist)) notFound()
  const address = artist.toLowerCase()
  const sample = !sql || process.env.INDEXER_DISABLED === "1"
  const page = await loadReport(address, sample).catch(() => null)
  const works = page ? selected(page) : []
  if (!page || !works.length) {
    return (
      <section className={styles.empty}>
        <Link href="/studio">← My work</Link>
        <h1>Files and services</h1>
        <p>There’s no preview available for {shortAddress(address)}.</p>
        <Link href={`/dependency/${address}`} prefetch={false}>Open full inventory →</Link>
        {address !== sampleArtist && <Link href="/studio/files">View another artist’s report →</Link>}
      </section>
    )
  }
  return (
    <ServicesReport
      key={address}
      address={address}
      name={page.name}
      sample={sample}
      works={works.map(({ title, img, url, video, programUrl, auction }) => ({
        title, image: img || video || "", href: url, video: !!video && !img,
        program: !!programUrl, hasAuction: !!auction,
      }))}
    />
  )
}
