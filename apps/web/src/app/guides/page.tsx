import Link from "next/link"
import { editorialWorks } from "@/lib/discovery-editorial"
import { Arrow, Artwork } from "@/components/discovery/Artwork"
import "./guides.css"

export const metadata = {
  title: "Guides",
  description: "Back up files, publish an artist page, run auctions and release generative work.",
}

const guides = [
  ["Backups", "Back up your artwork", "/backups", "Departure"],
  ["Auctions", "Run an auction", "/auctions", "the burden of existence"],
  ["Collections", "Show generative work", "/studio/plan/collection", "Form of Solitude"],
  ["Sites", "Host your auction site", "/sites", "I'm Ghost"],
  ["Artist page", "Build a gallery", "/studio/page-editor", "everywhere but here"],
  ["Files", "Check your files and hosting", "/studio/files", "Singularity"],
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
