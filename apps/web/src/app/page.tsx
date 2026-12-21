import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { Arrow, WorkCard } from "@/components/discovery/Artwork"
import { AuctionDiagram } from "@/components/discovery/AuctionDiagram"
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
      <Gallery works={works} />
      <div className={s.landing}>
        <section id="artist-tools" className={s.tools}>
          <div>
            <h1>Be your own <i>platform.</i></h1>
            <p>
              Artists should be able to publish, present, and sell their work without depending on any platform, including PND.
              <span>These tools let them do all three through websites and Ethereum contracts they own.</span>
            </p>
          </div>
          <AuctionDiagram />
          <div className={s.actions}>
            <Link href="/sites">Set up your site <Arrow /></Link>
          </div>
        </section>
        {solitude && <Solitude work={solitude} />}
        <Suspense fallback={null}><Auctions /></Suspense>
      </div>
    </>
  )
}
