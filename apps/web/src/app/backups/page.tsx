import type { Metadata } from "next"
import Link from "next/link"
import { Artwork } from "@/components/media/Artwork"
import { getAuctionShelf } from "@/lib/landing-auctions"
import { editorialWorks } from "@/lib/discovery-editorial"
import { BackupDesk } from "./BackupDesk"
import styles from "./backups.module.css"

export const metadata: Metadata = {
  title: "Back up your artwork",
  description: "Save files and playback instructions in a ZIP. Compare file copies on your device.",
}

export const dynamic = "force-dynamic"

export default async function Backups() {
  const shelf = process.env.DATABASE_URL && process.env.INDEXER_DISABLED !== "1"
    ? await getAuctionShelf().catch(() => [])
    : []
  const sample = editorialWorks().find(item => item.image.startsWith("/"))
  const work = shelf.find(item => item.artwork.kind === "image")
  return (
    <div className={styles.backups}>
      <BackupDesk>
        {work ? (
          <>
            <Link href={`/${work.tokenContract}/${work.tokenId}`} className={styles.image}>
              <Artwork media={work.artwork} alt={work.title || `Token #${work.tokenId}`} />
            </Link>
            <figcaption>
              <Link href={`/${work.tokenContract}/${work.tokenId}`}>
                <i>{work.title || `Token #${work.tokenId}`}</i>
              </Link>
              <Link href={`/artist/${work.seller}`}>Seller {work.sellerLabel} →</Link>
            </figcaption>
          </>
        ) : sample && (
          <>
            <Link href={sample.href} className={styles.image}>
              <img src={sample.image} alt={sample.title} />
            </Link>
            <figcaption>
              <Link href={sample.href}><i>{sample.title}</i></Link>
              {sample.artist && <Link href={sample.artist.href}>{sample.artist.name} →</Link>}
            </figcaption>
          </>
        )}
      </BackupDesk>
      <section className={styles.guide}>
        <h2>Generative art</h2>
        <div>
          <p>Include the source code, libraries, fonts and a reference image. Record the token ID, seed and any other inputs in your playback instructions.</p>
          <p>ZIP a project folder before adding it to keep its file structure. After downloading, open a second copy and check the result against your reference.</p>
        </div>
      </section>
    </div>
  )
}
