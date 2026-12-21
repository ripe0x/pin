"use client"

import Link from "next/link"
import { useAccount } from "wagmi"
import { studioToolHref } from "@/lib/studio-tools"
import { Arrow } from "./Artwork"

export function EditArtistPageLink() {
  const { address, status } = useAccount()
  if (status !== "connected") return null
  return (
    <Link href={studioToolHref(address, "artist-page")} prefetch={false}>
      Edit artist page <Arrow />
    </Link>
  )
}
