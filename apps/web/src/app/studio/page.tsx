import type { Metadata } from "next"
import { StudioArt } from "@/components/sites/StudioArt"
import { StudioLanding } from "./StudioLanding"
import "./landing.css"

export const metadata: Metadata = {
  title: "Studio",
  description: "Find your artwork, check where your files are stored and manage your artist page, auctions and collections.",
  robots: { index: false, follow: false },
}

export default function StudioPage() {
  return (
    <StudioLanding>
      <StudioArt />
    </StudioLanding>
  )
}
