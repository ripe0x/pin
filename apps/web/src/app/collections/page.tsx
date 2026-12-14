import type { Metadata } from "next"
import Link from "next/link"
import { ipfsToHttp } from "@pin/shared"
import { Icon } from "@/components/artist-page/PageChrome"
import { resolveDisplayNames } from "@/lib/artist-queries"
import { getContractMetadata, getRecentCollections } from "@/lib/collection-onchain"
import { getContractThumbnails } from "@/lib/catalog-thumbs"
import {
  SurfaceStatus,
  lifecycleStatus,
  saleWindowOf,
  shortAddress,
  surfaceFactory,
} from "@/lib/collection"
import { mintLine } from "@/lib/discovery"
import { MINT_COLLECTIONS } from "@/lib/mint-collections"
import { getCollectionTokens, getMintSnapshot } from "@/lib/mint-onchain"
import s from "@/components/discovery/pages.module.css"

export const metadata: Metadata = {
  title: "Collections",
  description:
    "Release onchain art as sovereign collections you own. Every token keeps its own identity and onchain Mint Mark. Mainnet only. Honest pricing.",
}

export const revalidate = 3600

type Row = {
  key: string
  href: string
  name: string
  artist?: { name: string; href: string }
  eyeline: string
  about: string | null
  images: string[]
  count: string
}

export default async function CollectionsHome() {
  const now = Math.floor(Date.now() / 1000)
  const curated = MINT_COLLECTIONS.filter((d) => !d.customLayout)
  const factory = surfaceFactory()
  const [releases, recent] = await Promise.all([
    Promise.all(curated.map(async (desc): Promise<Row> => {
      const [snap, tokens] = await Promise.all([
        getMintSnapshot(desc).catch(() => null),
        getCollectionTokens(desc).catch(() => []),
      ])
      const line = snap && mintLine(snap, now)
      const hero = desc.hero.kind === "static" ? [desc.hero.url] : []
      return {
        key: desc.slug,
        href: `/mint/${desc.slug}`,
        name: desc.name,
        artist: desc.artist,
        eyeline: desc.medium ?? line?.state ?? "Collection",
        about: desc.description ?? null,
        images: tokens.length >= 2 ? tokens.slice(0, 2).map((t) => t.imageUrl) : hero,
        count: line ? `${line.count} · ${line.state}` : "",
      }
    })),
    factory ? getRecentCollections(factory, 8).catch(() => []) : [],
  ])

  const listed = new Set(curated.flatMap((d) => [d.address, d.tokenContract?.address].filter(Boolean).map((a) => a!.toLowerCase())))
  const surfaces = recent.filter((c) => !listed.has(c.address.toLowerCase()))
  const [names, metas, thumbs] = await Promise.all([
    resolveDisplayNames(surfaces.map((c) => c.owner)).catch(() => new Map<string, string>()),
    Promise.all(surfaces.map((c) => getContractMetadata(c.address, c.renderer).catch(() => null))),
    // First indexed piece per collection, for those whose metadata has no image.
    getContractThumbnails(surfaces.map((c) => c.address)).catch(() => ({} as Record<string, string>)),
  ])
  const rows: Row[] = [
    ...releases,
    ...surfaces.map((c, i) => {
      const status = lifecycleStatus(saleWindowOf(c), c.minted, now)
      const cap = c.cfg.supplyCap
      const state =
        status === SurfaceStatus.Open ? "Minting now"
        : status === SurfaceStatus.Scheduled ? "Mint upcoming"
        : cap > 0n && c.minted >= cap ? "Minted out"
        : "Mint closed"
      const owner = c.owner.toLowerCase()
      const thumb = thumbs[c.address.toLowerCase()]
      // An inline onchain image is sent twice (HTML and RSC payload); skip large ones.
      const image = metas[i]?.image || (thumb && !(thumb.startsWith("data:") && thumb.length > 65_536) ? thumb : undefined)
      return {
        key: c.address,
        href: `/collections/${c.address}`,
        name: c.name,
        artist: { name: names.get(owner) ?? shortAddress(c.owner), href: `/artist/${owner}` },
        eyeline: state,
        about: metas[i]?.description ?? null,
        images: image ? [ipfsToHttp(image)] : [],
        count: cap > 0n ? `${c.minted} of ${cap} minted` : `${c.minted} minted`,
      }
    }),
  ]

  return (
    <div className={s.page}>
      <header className={s.head}>
        <h1>Collections</h1>
        <Link href="/studio/plan/collection" className={s.text}>
          Plan a collection <Icon name="arrow" />
        </Link>
      </header>
      {rows.length === 0 && <p className={s.empty}>No collections yet.</p>}
      {rows.map((row) => (
        <article className={s.series} key={row.key}>
          <div>
            <p className={s.eyeline}>{row.eyeline}</p>
            <h2><Link href={row.href} prefetch={false}>{row.name}</Link></h2>
            {row.artist && (
              <Link href={row.artist.href} prefetch={false} className={s.credit}>
                <bdi>{row.artist.name}</bdi> <Icon name="arrow" />
              </Link>
            )}
            {row.about && <p>{row.about}</p>}
            <div className={s.tail}>
              <Link href={row.href} prefetch={false} className={s.text}>
                View collection <Icon name="arrow" />
              </Link>
              <small>{row.count}</small>
            </div>
          </div>
          {row.images.length > 0 && (
            <Link href={row.href} prefetch={false} tabIndex={-1} aria-hidden="true"
              className={`${s.spread} ${row.images.length === 1 ? s.single : ""}`}>
              {row.images.map((src) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={src} src={src} alt="" loading="lazy" />
              ))}
            </Link>
          )}
        </article>
      ))}
    </div>
  )
}
