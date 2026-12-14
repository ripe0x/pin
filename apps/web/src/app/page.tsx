import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { Arrow, WorkCard } from "@/components/discovery/Artwork"
import { Hosting, Notes, Solitude, Homage } from "@/components/discovery/Features"
import { Gallery } from "@/components/discovery/Gallery"
import { ActivityFeed } from "@/components/home/v2/ActivityFeed"
import { discovery, hasIndex } from "@/lib/discovery-data"
import { artistDirectory } from "@/lib/discovery"
import { getVenueModel } from "@/lib/landing-venue"
import s from "@/components/discovery/discovery.module.css"

export const metadata: Metadata = {
  title: "Tools for independent artists",
  description: "Explore art, auctions and collections. Publish an artist page, run auctions and release generative art with your own contracts.",
}

export const dynamic = "force-dynamic"

const questions = [
  ["What happens if PND goes offline?", "Your contracts stay on Ethereum. A gallery you host yourself can stay online. Keep copies of your files and check which services your artwork uses.", "/backups", "Back up your artwork"],
  ["Do I need a website?", "No. Connect your wallet to publish indexed works on PND. You can also download your gallery and host it on your own domain.", "/studio/page-editor", "Edit artist page"],
  ["How do I run my own auction?", "Create an auction house with your wallet, choose a work and set the reserve and duration. Collectors can bid on PND. To accept bids on your own site, fork and deploy the open-source template.", "/studio/plan/auction", "Plan an auction"],
  ["Can I release generative art?", "Yes. A generative collection needs a renderer, the program that draws each work. Deploy a compatible renderer, then connect it in the studio.", "/studio/plan/collection", "Plan a collection"],
  ["What should I save for a generative work?", "Save the source code, the libraries it uses, the seed for each work and a reference image. Include instructions for running it.", "/backups", "Back up your artwork"],
  ["Can I use the auction template for a mint?", "The auction template supports bidding. A collection mint needs its own sale contract and mint page.", "/sites", "Compare hosting options"],
]

async function RecentReleases() {
  const model = await getVenueModel().catch(() => null)
  if (!model?.recent.length) return null
  return (
    <section className={s.releases}>
      <h3>Recent releases</h3>
      <div>
        {model.recent.map(release => (
          <Link key={release.address} href={release.href} prefetch={false}>
            <span>{release.name}</span><Arrow />
          </Link>
        ))}
        <Link href="/collections">All collections <Arrow /></Link>
      </div>
    </section>
  )
}

export default async function HomePage() {
  const { works, auctions } = await discovery()
  const gallery = works.filter(work => work.artist)
  const notes = gallery.filter(work => work.note).sort((a, b) => Number(b.href.endsWith("/75709")) - Number(a.href.endsWith("/75709")))
  const solitude = gallery.find(work => work.href === "/mint/form-of-solitude")
  const homage = gallery.find(work => work.href === "/collections/homage")
  return (
    <>
      <Gallery works={gallery} />
      <div className={s.landing}>
        <section id="artist-tools" className={s.tools}>
          <div>
            <h1>Own your contracts.<br /><i>Choose your host.</i></h1>
            <p>Use PND to back up your artwork, release collections and run auctions. Publish your artist page on PND or download a gallery for your own site.</p>
            <div className={s.explain}>
              <strong>Your contracts don&rsquo;t change.</strong>
              <p>Host your page on PND, on your own site, or both. Bids go to the same auction contract.</p>
            </div>
            <div className={s.actions}>
              <Link href="/studio/page-editor">Edit artist page <Arrow /></Link>
              <Link href="/sites">Auction hosting <Arrow /></Link>
            </div>
          </div>
          <Hosting
            work={gallery[0]}
            others={artistDirectory(gallery).filter(w => w.artist.href !== gallery[0]?.artist?.href).slice(0, 3)}
          />
        </section>
        <Notes works={notes} />
        {solitude ? <Solitude work={solitude} /> : homage && <Homage work={homage} />}
        <section className={s.section} id="available-now">
          <div className={s.head}>
            <h2>{auctions?.length ? "Selected auctions" : "Auctions"}</h2>
            <Link href="/auctions">All auctions <Arrow /></Link>
          </div>
          {auctions?.length ? (
            <div className={s.auctions}>
              {auctions.slice(0, 4).map(work => <WorkCard work={work} key={work.href} />)}
            </div>
          ) : (
            <div className={s.noAuctions}>
              <p>{auctions ? "No auctions are open right now." : "Live auction data is unavailable."}</p>
              <Link href="/collections">Browse collections <Arrow /></Link>
            </div>
          )}
          {hasIndex && <Suspense fallback={null}><RecentReleases /></Suspense>}
          {hasIndex && (
            <details className={s.feed}>
              <summary>Latest activity</summary>
              <Suspense fallback={<p>Loading activity…</p>}><ActivityFeed /></Suspense>
            </details>
          )}
        </section>
        <section className={s.faq}>
          <div>
            <h2>Artist <i>FAQ</i></h2>
            <p>Hosting, backups, contracts and generative art.</p>
            <Link href="/studio">Open artist studio <Arrow /></Link>
            <Link href="/about">About PND <Arrow /></Link>
          </div>
          <div>
            {questions.map(([title, answer, href, action]) => (
              <details key={title}>
                <summary>{title}</summary>
                <p>{answer}</p>
                <Link href={href}>{action} <Arrow /></Link>
              </details>
            ))}
          </div>
        </section>
      </div>
    </>
  )
}
