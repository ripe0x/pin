import Link from "next/link"
import { editorialWorks } from "@/lib/discovery-editorial"
import { Arrow, Artwork } from "@/components/discovery/Artwork"
import "./guides.css"

export const metadata = {
  title: "Guides",
  description: "Check artwork dependencies, publish an artist page, run auctions and release generative work.",
}

const guides = [
  ["Preservation", "Preserve Foundation work", "/preserve", "Departure"],
  ["Auctions", "Run an auction", "/auctions#auction-guide", "the burden of existence"],
  ["Collections", "Release a collection", "/docs/surface/guides/surface-v2", "Form of Solitude"],
  ["Sites", "Set up your own site", "/sites", "I'm Ghost"],
  ["Artist page", "Build a gallery", "/studio/page-editor", "everywhere but here"],
  ["Dependencies", "Check what your work relies on", "/dependency", "Singularity"],
  ["Listings", "Cancel marketplace listings", "/guides/delist", "Love Thy Neighbour"],
]
export default function GuidesIndexPage() {
  const works = editorialWorks()
  return (
    <div className="pnd-guides">
      <div>
        <h1>Guides</h1>
        <Link href="/docs">
          Documentation <Arrow />
        </Link>
      </div>
      <ul>
        {guides.map(([category, title, href, art]) => (
          <li key={href}>
            <Link href={href} prefetch={false}>
              <span>
                <Artwork work={works.find((work) => work.title === art) || works[0]} />
              </span>
              <small>{category}</small>
              <h2>{title}</h2>
              <i>
                <Arrow />
              </i>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
