"use client"

import { useQuery } from "@tanstack/react-query"
import Link from "next/link"
import { Artwork } from "@/components/media/Artwork"
import type { ArtistSelection } from "@/lib/artist-selected-works"
import styles from "./tbd.module.css"

export function PreviousWork({ address }: { address: string }) {
  const { data } = useQuery({
    queryKey: ["artist-selected-works", address.toLowerCase()],
    queryFn: async ({ signal }): Promise<ArtistSelection> => {
      const response = await fetch(`/api/artist/${address}/selected-works`, { signal })
      if (!response.ok) throw new Error("Gallery unavailable")
      return response.json()
    },
    staleTime: 300_000,
    retry: 1,
  })
  if (!data?.total) return null

  return <section>
    <h3>Previous work</h3>
    {data.works.length > 0 && <div className={styles.tiles}>
      {data.works.map(item => <Link key={item.contract + ":" + item.tokenId} prefetch={false}
        href={`${item.surface ? "/collections" : ""}/${item.contract}/${item.tokenId}`}>
        <div className={styles.media}>
          <Artwork media={{ kind: "image", src: item.imageUrl, width: null, height: null }}
            alt="" className="w-full h-full object-contain" />
        </div>
        {item.title}
      </Link>)}
    </div>}
    <Link className={styles.link} prefetch={false} href={`/artist/${address}`}>
      {data.total === 1 ? "View artist profile" : `View all ${data.total.toLocaleString("en-US")} works`} ↗
    </Link>
  </section>
}
