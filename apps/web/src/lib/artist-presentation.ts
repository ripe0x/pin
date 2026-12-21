import "server-only"
import type { ArtistPage } from "./artist-page"
import { images } from "./solitude-gallery"
import { editorialWorks } from "./discovery-editorial"

export function editorialPage(id: string): ArtistPage {
  const slug = id.toLowerCase()
  const works = editorialWorks().filter(w => w.artist?.href === "/artist/" + slug || w.artist?.ens === slug)
  const page: ArtistPage = {
    address: works[0]?.artist?.href.slice("/artist/".length) || slug,
    name: works[0]?.artist?.name || "",
    statement: "",
    url: "",
    items: [],
  }
  if (id === "anton-dubrovin" && works.length) {
    page.url = "https://www.antondubrovin.xyz/formofsolitude/"
    page.statement =
      "Each piece in Form of Solitude has its own shape and colour. Pieces held in the same wallet move together."
    page.items = [3, 1, 2, 4, 5, 6].map((n) => ({
      id: "form-" + n,
      title: "Form of Solitude #" + n,
      img: "https://arweave.net/" + images[n - 1],
      text: "",
      visible: true,
      url: works[0].href + "/" + n,
      programUrl: "/works/form-of-solitude/" + n,
    }))
    return page
  }
  page.items = works.map((w) => ({
    id: w.href,
    title: w.title,
    visible: true,
    text: w.note || "",
    img: w.image,
    url: w.href,
  }))
  return page
}
