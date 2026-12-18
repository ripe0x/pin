import type { Metadata } from "next"
import { SITE_TITLE, SITE_URL } from "@pin/shared"
import { cardWidth, cardHeight } from "./artist-grid"

export const directory = {
  id: "directory",
  name: "Artists",
  description: "Browse artists and their work on PND. Find a profile by name, ENS, or wallet address.",
}

export function artistMetadata({ id, name, description, revision = 0, empty = false }: {
  id: string
  name: string
  description: string
  revision?: number
  empty?: boolean
}): Metadata {
  const slug = id.toLowerCase()
  const index = slug === directory.id
  const url = SITE_URL + (index ? "/artists" : "/artist/" + slug)
  const image = {
    url: SITE_URL + "/share/artist/" + slug + (revision ? "?v=" + revision : ""),
    width: cardWidth,
    height: cardHeight,
    type: "image/png",
    alt: index ? "Artists on PND" : name + " on PND",
  }
  const title = name + " | " + SITE_TITLE
  return {
    title: name,
    description,
    alternates: { canonical: url },
    openGraph: {
      title, description, url, siteName: SITE_TITLE, type: index ? "website" : "profile",
      images: [image],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
    ...(empty && { robots: { index: false, follow: false } }),
  }
}

export function workCount(total: number) {
  return total.toLocaleString("en-US") + (total === 1 ? " work" : " works")
}
