import type { Metadata } from "next"
import { Faq } from "@/components/sites/Faq"
import { sampleArtist, StudioArt } from "@/components/sites/StudioArt"
import { HostingOptions } from "./HostingOptions"
import "./sites.css"

export const dynamic = "force-dynamic"

const title = "Auction hosting"
const description =
  "Host your auctions on PND, link to them from your gallery or run an open-source bidding site on your own domain."

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, type: "website" },
  twitter: { card: "summary_large_image", title, description },
}

export default function SitesPage() {
  return (
    <div className="pnd-hosting">
      <HostingOptions sampleArtist={sampleArtist}>
        <StudioArt />
      </HostingOptions>
      <Faq />
    </div>
  )
}
