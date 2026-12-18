import { StudioArt } from "@/components/sites/StudioArt"
import { StudioLanding } from "../StudioLanding"
import "../landing.css"

export const metadata = {
  title: "Create a collection",
  robots: { index: false, follow: false },
}

export default function CreateCollection() {
  return (
    <StudioLanding create>
      <StudioArt />
    </StudioLanding>
  )
}
