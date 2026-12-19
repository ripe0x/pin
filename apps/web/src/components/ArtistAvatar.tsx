"use client"

import { useState } from "react"
import { AddressZorb } from "./AddressZorb"

export function ArtistAvatar({ address, src, className }: {
  address: string
  src: string | null
  className: string
}) {
  const [failed, fail] = useState<string>()
  if (!src || failed === src) return <AddressZorb address={address} className={className} />

  // Postimages returns a decodable "image removed" PNG with HTTP 404.
  // Read its CORS-visible status without another request. Other avatar
  // hosts need not support CORS for a normal image to display.
  const postimage = src.startsWith("https://i.postimg.cc/")
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={className + " object-cover"}
      alt=""
      crossOrigin={postimage ? "anonymous" : undefined}
      src={src}
      onError={() => fail(src)}
      onLoad={({ currentTarget }) => {
        if (!postimage) return
        const resource = performance.getEntriesByName(currentTarget.currentSrc, "resource").at(-1) as PerformanceResourceTiming | undefined
        if (resource && resource.responseStatus >= 400) fail(src)
      }}
    />
  )
}
