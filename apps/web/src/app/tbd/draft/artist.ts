"use server"

import { getArtistIdentity } from "@/lib/artist-queries"

export async function artistName(address: string) {
  if (!/^0x[a-f0-9]{40}$/i.test(address)) return null
  return (await getArtistIdentity(address)).displayName
}
