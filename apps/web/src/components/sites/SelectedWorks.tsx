"use client"

import Link from "next/link"
import { useState } from "react"
import { Artwork } from "@/components/discovery/Artwork"
import { useGeneratedArt } from "@/components/collections/homage/synthetic-punk"
import type { GalleryWork } from "@/lib/discovery"

function Sample({ seed, status }: { seed: number; status: number }) {
  const { src } = useGeneratedArt(seed, status, 512)
  return (
    <div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} alt="" width={512} height={512} />}
    </div>
  )
}

export function SelectedWorks({ works }: { works: GalleryWork[] }) {
  const [unavailable, setUnavailable] = useState(false)
  const artist = works[0]?.artist

  if (unavailable || !artist) {
    return (
      <Link className="studio-art" href="/collections/homage">
        <div className="studio-art-row studio-art-samples">
          <Sample seed={3} status={0} />
          <Sample seed={43} status={1} />
          <Sample seed={85} status={2} />
        </div>
        <span>Homage to the Punk by ripe · Generative previews →</span>
      </Link>
    )
  }

  return (
    <div className="studio-art">
      <div className="studio-art-row">
        {works.map((work) => (
          <Link key={work.href} href={work.href} prefetch={false}>
            <Artwork work={work} onUnavailable={() => setUnavailable(true)} />
          </Link>
        ))}
      </div>
      <Link href={artist.href} prefetch={false}>Selected works by {artist.name} →</Link>
    </div>
  )
}
