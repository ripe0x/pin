import { isThumbnail } from "./artist-card-works"
import { maxWorks } from "./artist-grid"

export type ArtistWork = {
  contract: string
  tokenId: string
  title: string
  imageUrl: string
  surface: boolean
}
export type ArtistSelection = { total: number; works: ArtistWork[] }

// The catalog is newest first. Keep the most recent work, then favor pieces
// held by others. Consider different contracts before revisiting a collection.
export function selectArtistWorks(rows: (ArtistWork & { collected: boolean })[]): ArtistWork[] {
  const ready = rows.filter(row => isThumbnail(row.imageUrl))
  if (!ready.length) return []
  const rest = ready.slice(1)
  const ordered = [ready[0], ...rest.filter(r => r.collected), ...rest.filter(r => !r.collected)]
  const contracts = new Set<string>()
  const images = new Set<string>()
  const series = new Set<string>()
  const works: ArtistWork[] = []
  for (const distinct of [true, false]) {
    for (const { contract, tokenId, title, imageUrl, surface } of ordered) {
      const family = title.toLowerCase().replace(/\s*#\s*\d+$/, "").trim()
      if (distinct && contracts.has(contract)) continue
      if (images.has(imageUrl) || (family && series.has(family))) continue
      works.push({ contract, tokenId, title, imageUrl, surface })
      contracts.add(contract)
      images.add(imageUrl)
      series.add(family)
      if (works.length === maxWorks) return works
    }
  }
  return works
}
