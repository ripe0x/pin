import { StudioLanding } from "../StudioLanding"

export const metadata = { title: "Sales", robots: { index: false, follow: false } }

export default function Page() {
  return <StudioLanding tool="auctions" />
}
