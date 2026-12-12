import { editorialWorks } from "@/lib/discovery-editorial"
import { SelectedWorks } from "./SelectedWorks"
import "./studio-art.css"

export const sampleArtist = "0xfc8f57a04f4df6f167599162bf5fdaa098ac18cc"

export function StudioArt() {
  const works = editorialWorks().filter((work) => work.artist?.href === `/artist/${sampleArtist}`).slice(0, 3)
  return <SelectedWorks works={works} />
}
