import type { Metadata } from "next"
import { Faq } from "@/components/sites/Faq"
import { StudioArt } from "@/components/sites/StudioArt"
import { DeployButtons } from "@/components/sites/DeployButtons"
import "./sites.css"

export const dynamic = "force-dynamic"

const title = "Your own site"
const description =
  "Run a site on your own domain. Collectors can bid on your site and on PND through the same auction house on Ethereum."

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, type: "website" },
  twitter: { card: "summary_large_image", title, description },
}

export default function SitesPage() {
  return (
    <div className="pnd-hosting">
      <section className="artist-site">
        <div>
          <h1>Run <em>your own site</em></h1>
          <p>
            You can start running auctions on PND before you have a website. From the first listing,
            your auction house is a contract you own on Ethereum.
          </p>
          <p>
            When you add a site on your own domain, collectors can bid there and on PND.
            Both sites use the same auction house. Your site can keep taking bids even if PND goes offline.
          </p>
        </div>
        <StudioArt />
      </section>
      <section className="site-setup">
        <div>
          <h2>Set up your site</h2>
          <p>Make your own copy of the open-source template. You control the code, the design, and where the site runs.</p>
        </div>
        <DeployButtons />
      </section>
      <Faq />
    </div>
  )
}
