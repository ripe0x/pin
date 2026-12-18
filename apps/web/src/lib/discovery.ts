export type GalleryArtist = {
  name: string
  href: string
  address?: string
  ens?: string
}

export type GalleryWork = {
  thumbnailKey?: string
  title: string
  href: string
  image: string
  ratio?: number
  video?: boolean
  artist?: GalleryArtist
  note?: string
  auction?: { seller: string; price: string; hasBid: boolean }
}

/** Mint state and count line for a collection. Snapshot fields are decimal strings; "0" means unset. */
export function mintLine(
  snap: { minted: string; cap: string; mintStart: string; mintEnd: string },
  now: number,
) {
  const minted = Number(snap.minted)
  const cap = Number(snap.cap)
  const count = cap ? `${minted} of ${cap} minted` : `${minted} minted`
  const state =
    cap && minted >= cap ? "Minted out"
    : Number(snap.mintEnd) && now >= Number(snap.mintEnd) ? "Mint closed"
    : Number(snap.mintStart) > now ? "Mint upcoming"
    : "Minting now"
  return { state, count, open: state === "Minting now" || state === "Mint upcoming" }
}

// Registered mints have their own listing. Remaining primitive V2 pages
// are read-only, and a custom V1 minter may have no readable sale window.
export function surfaceMintState(
  { primitiveV2, minted, cfg, sale }: {
    primitiveV2: boolean
    minted: bigint
    cfg: { supplyCap: bigint }
    sale: { mintStart: bigint; mintEnd: bigint } | null
  },
  now: number,
) {
  if (cfg.supplyCap > 0n && minted >= cfg.supplyCap) return "Minted out"
  if (primitiveV2 || !sale) return "Collection"
  return mintLine({
    minted: String(minted),
    cap: String(cfg.supplyCap),
    mintStart: String(sale.mintStart),
    mintEnd: String(sale.mintEnd),
  }, now).state
}

/** Keep the first cover and credit, but search every name attached to the same wallet. */
export function artistDirectory(works: GalleryWork[], term = "") {
  const artists = new Map<string, GalleryWork & { artist: GalleryArtist; names: Set<string> }>()
  for (const work of works) {
    const artist = work.artist
    if (!artist) continue
    const href = artist.address ? "/artist/" + artist.address.toLowerCase() : artist.href
    const key = href.toLowerCase()
    const row = artists.get(key) ?? { ...work, artist: { ...artist, href }, names: new Set<string>() }
    row.names.add(artist.name.toLowerCase())
    if (artist.ens) {
      row.artist.ens = artist.ens
      row.names.add(artist.ens.toLowerCase())
    }
    artists.set(key, row)
  }
  const query = term.trim().toLowerCase()
  return [...artists.values()]
    .filter(({ artist, names }) => artist.href.toLowerCase().startsWith("/artist/" + query)
      || [...names].some(name => name.includes(query)))
    .sort((a, b) => a.artist.name.localeCompare(b.artist.name, "en"))
}

export function distinctWorks(works: GalleryWork[]) {
  const byToken = new Map<string, GalleryWork>()
  for (const work of works) {
    const key = work.href.toLowerCase()
    if (!byToken.has(key)) byToken.set(key, work)
  }
  return [...byToken.values()]
}

type Frame = { x: number; width: number; height: number }
type Arrangement = [Frame | null, Frame, Frame | null]

/**
 * Position by intrinsic aspect ratio. The main work gets its space first.
 * Equal-area neighbours share the smaller constraint so mixed formats balance.
 */
export function arrangeGallery(
  width: number,
  height: number,
  inset: number,
  center: number,
  left?: number,
  right?: number,
): Arrangement {
  const rail = width - 2 * inset
  const maxHeight = height * (width <= 760 ? 0.985 : 0.93)
  const singleWidth = Math.min(rail, maxHeight * center)
  const frame = (x: number, w: number, ratio: number) => ({ x, width: w, height: w / ratio })
  const single: Arrangement = [null, frame(0, singleWidth, center), null]
  if (!left || !right || width <= 760 || rail < height * 1.48 || height < 255 ||
      center > 2.05 || center < 0.46) return single

  const main = Math.min(rail * 0.57, maxHeight * center)
  const gap = Math.min(84, Math.max(24, rail * 0.035))
  const room = (rail - main) / 2 - gap
  const area = Math.min(
    0.225 * main ** 2 / center,
    room ** 2 / Math.max(left, right),
    (height * 0.56) ** 2 * Math.min(left, right),
  )
  const smallest = Math.sqrt(area / Math.max(left, right, 1 / left, 1 / right))
  if (smallest < Math.min(98, rail * 0.092)) return single

  const gutter = Math.min(
    (rail - main) / 2 - Math.sqrt(area * Math.max(left, right)),
    gap + Math.min(rail * 0.056, (rail * 0.57 - main) * 0.21),
  )
  function side(sign: number, ratio: number) {
    const w = Math.sqrt(area * ratio)
    return frame(sign * ((main + w) / 2 + gutter), w, ratio)
  }
  return [side(-1, left), frame(0, main, center), side(1, right)]
}
