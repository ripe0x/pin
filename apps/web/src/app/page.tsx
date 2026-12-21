import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { Arrow, WorkCard } from "@/components/discovery/Artwork"
import { Solitude } from "@/components/discovery/Features"
import { Gallery } from "@/components/discovery/Gallery"
import { featuredAuctions } from "@/lib/discovery-data"
import { editorialWorks } from "@/lib/discovery-editorial"
import s from "@/components/discovery/discovery.module.css"

export const metadata: Metadata = {
  title: "Tools for independent artists",
  description: "Explore art, auctions and releases. Run auctions and release generative art with your own contracts.",
}

export const dynamic = "force-dynamic"

async function Auctions() {
  const auctions = await featuredAuctions()
  if (!auctions?.length) return null
  return (
    <section className={s.section} id="available-now">
      <div className={s.head}>
        <h2>Open auctions</h2>
        <Link href="/auctions">All auctions <Arrow /></Link>
      </div>
      <div className={s.auctions}>
        {auctions.slice(0, 4).map(work => <WorkCard work={work} key={work.href} />)}
      </div>
    </section>
  )
}

export default function HomePage() {
  const works = editorialWorks()
  const solitude = works.find(work => work.href === "/mint/form-of-solitude")
  return (
    <>
      <h1 className="sr-only">PND · Featured artwork</h1>
      <Gallery works={works} />
      <div className={s.landing}>
        {solitude && <Solitude work={solitude} />}
        <Suspense fallback={null}><Auctions /></Suspense>
      </div>
    </>
  )
}
