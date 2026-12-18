import { maxWorks } from "./artist-grid"

const derivative = /^https:\/\/pnd\.fyi\/cdn\/media-cache\/v1\/[a-f0-9]{2}\/[a-f0-9]{64}\.webp$/
export const isThumbnail = (url: string) => derivative.test(url)

export type CardWork = { contract: string; tokenId: string; url: string | null }

// Fill the four slots in published order or across collection periods.
// Leave a slot open for a pending representative instead of repeating a
// collection while the worker prepares it.
export function cardWorks(rows: CardWork[]) {
  const covers = new Set<string>()
  const missing: CardWork[] = []
  for (const row of rows) {
    if (!row.url) missing.push(row)
    else if (isThumbnail(row.url)) covers.add(row.url)
    if (covers.size + missing.length === maxWorks) break
  }
  return { covers: [...covers], missing }
}
