import "server-only"
import { getArtistGalleryPage, type GalleryItem } from "./artist-queries"
import { getTokenMediaFromMetadata } from "./indexer-queries"
import {
  applySelection,
  emptyPage,
  fromToken,
  limit,
  selected,
  tokenKey,
  type ArtistPage,
  type PageWork,
} from "./artist-page"
import { readArtistPage } from "./artist-page-store"
import { images } from "./solitude-gallery"
import { editorialWorks } from "./discovery-editorial"

export function editorialPage(id: string): ArtistPage {
  const slug = id.toLowerCase()
  const works = editorialWorks().filter(w => w.artist?.href === "/artist/" + slug || w.artist?.ens === slug)
  const page = emptyPage(works[0]?.artist?.href.slice("/artist/".length) || slug, works[0]?.artist?.name)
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

export async function presentationWorks(tokens: GalleryItem[]): Promise<PageWork[]> {
  const media = await getTokenMediaFromMetadata(tokens)
  return tokens.map((token) => {
    const original = media.get(tokenKey(token))
    const animationUrl = original?.animationUrl
    const work = fromToken({ ...token, imageUrl: original?.imageUrl || token.imageUrl, animationUrl })
    // Fetch large inline programs on Play or Download only.
    if (work.program) {
      work.programUrl = "/api/artwork-program" + work.url
      delete work.program
    }
    return work
  })
}

export async function presentation(
  address: string,
  name: string,
  tokens: GalleryItem[],
  editing = false,
) {
  const { selection, enabled, revision } = await readArtistPage(address)
  const base = emptyPage(address.toLowerCase(), name)
  const missing = new Set(selection?.items.map((w) => w.id))
  for (const token of tokens) missing.delete(tokenKey(token))
  const extra = missing.size ? await getArtistGalleryPage(address, 0, limit, missing) : null
  // Resolve signed IDs independently of cursor position. A new mint can
  // push an artist's featured work beyond the first page.
  const all = [...new Map([...tokens, ...(extra?.tokens ?? [])].map((t) => [tokenKey(t), t])).values()]
  const chosen = editing
    ? all
    : selection
      ? all.filter((t) => selection.items.some((w) => w.id === tokenKey(t)))
      : all.slice(0, 5)
  base.items = (await presentationWorks(chosen)).map((w, i) => ({ ...w, visible: i < 5 }))
  const page = selection ? applySelection(base, selection) : base
  const incomplete = !!selection && selected(page).length !== selection.items.length
  return { page, enabled, revision, published: !!selection, incomplete }
}
