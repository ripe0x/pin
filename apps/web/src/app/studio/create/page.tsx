import { StudioLanding } from "../StudioLanding"

export const metadata = { title: "Create a collection", robots: { index: false, follow: false } }

export default function Page() {
  return <StudioLanding tool="create" />
}
