import type { Metadata } from "next"
import { pageMetadata, shareImage, summary } from "@/lib/page-metadata"
import Link from "next/link"
import { notFound } from "next/navigation"
import { MintPanel } from "@/components/mint/MintPanel"
import { CuratedLayoutSlot } from "@/components/mint/curated-layouts"
import { CollectionStage } from "@/components/mint/CollectionStage"
import { AggregateStats } from "@/components/mint/AggregateStats"
import { SeatGrid } from "@/components/mint/SeatGrid"
import { RecentMints } from "@/components/mint/RecentMints"
import { OwnedHomages } from "@/components/mint/OwnedHomages"
import {
  getAggregateStats,
  getCollectionArt,
  getCollectionTokens,
  getMintSnapshot,
  getSeatStates,
} from "@/lib/mint-onchain"
import { OptimizedImage } from "@/components/OptimizedImage"
import { Icon } from "@/components/artist-page/PageChrome"
import { mintLine } from "@/lib/discovery"
import s from "@/components/discovery/pages.module.css"
import { resolveMintCollection } from "@/lib/mint-collections"
import { evmNowAddressUrl, shortAddress } from "@/lib/collection"

type Params = Promise<{ contract: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { contract } = await params
  const desc = resolveMintCollection(contract)
  if (!desc) return { title: "Mint" }
  // Title/description come from the token's onchain metadata (tokenURI JSON)
  // when the hero carries the collection identity (Vouch's shared cube); the
  // descriptor is the fallback — and the only source when `identityFromHero`
  // is false (Homage: the hero is just a sample token whose own name would
  // mislabel the page). getCollectionArt is cached, so this shares the fetch
  // with the page render below.
  const art = await getCollectionArt(desc).catch(() => null)
  const heroIdentity = desc.identityFromHero !== false
  const name = (heroIdentity ? art?.name : null) ?? desc.name
  const description = (heroIdentity ? art?.description : null) ?? desc.description
  return pageMetadata({
    title: `Mint · ${name}`,
    shareTitle: name,
    description: summary(description, `Mint ${name} on PND.`),
    path: `/mint/${desc.slug}`,
    image: shareImage(art?.imageUrl ?? (desc.hero.kind === "static" ? desc.hero.url : null)),
  })
}

export default async function MintCollectionPage({ params }: { params: Params }) {
  const { contract } = await params
  const desc = resolveMintCollection(contract)
  if (!desc) notFound()

  const [snapshot, art, stats, seats] = await Promise.all([
    getMintSnapshot(desc),
    getCollectionArt(desc),
    getAggregateStats(desc),
    getSeatStates(desc),
  ])

  // Curated collections own the whole page (descriptor `customLayout`): the
  // registered client layout gets the same server-fetched data the standard
  // surface would use. Metadata/OG above are shared either way.
  if (desc.customLayout) {
    return (
      <CuratedLayoutSlot
        layoutKey={desc.customLayout}
        collectionId={contract}
        snapshot={snapshot}
        art={art}
        selectorData={seats}
      />
    )
  }

  const heroAspect = desc.heroAspect ?? "1 / 1"
  // Prefer the onchain metadata (name/description from the tokenURI JSON) when
  // the hero carries the collection identity; otherwise (identityFromHero:
  // false — the hero is a sample token) the descriptor always names the page.
  const heroIdentity = desc.identityFromHero !== false
  const title = (heroIdentity ? art?.name : null) ?? desc.name
  const description = (heroIdentity ? art?.description : null) ?? desc.description
  const line = mintLine(snapshot, Math.floor(Date.now() / 1000))
  const tokens = await getCollectionTokens(desc).catch(() => [])

  return (
    <div className={`${s.page} ${s.dark}`}>
      <header className={s.head}>
        <div>
          <Link href="/collections" className={s.back}><Icon name="arrow" angle={180} /> Releases</Link>
          <h1>{title}</h1>
          {desc.artist && (
            <Link href={desc.artist.href} className={s.credit}>
              <bdi>{desc.artist.name}</bdi> <Icon name="arrow" />
            </Link>
          )}
        </div>
        <div className={s.intro}>
          {description && <p>{description}</p>}
          {/* While minting is open, the mint panel shows the count. */}
          {!line.open && <small>{line.count} · {line.state}</small>}
        </div>
      </header>

      {/* Minting keeps its existing controls. The seat grid is the picker
          for chosen-seat collections, so it stays after the mint closes. */}
      {(line.open || seats.length > 0) && (
        <section className={`${s.legacy} ${s.mint}`} aria-label="Mint">
          {/* Shared-aggregate collections (one evolving artwork) need the
              stage; otherwise the grid below already shows every piece. */}
          {line.open && art && desc.layout === "shared-aggregate" && (
            <CollectionStage
              collectionId={contract}
              cubeImageUrl={art.imageUrl}
              cubeAnimationUrl={art.animationUrl}
              title={title}
              heroAspect={heroAspect}
              pieceAspect={desc.pieceAspect}
              aggregateLabel={desc.layout === "shared-aggregate" ? "Cube" : "Cover"}
            />
          )}
          <div>
            <MintPanel collectionId={contract} snapshot={snapshot} selectorData={seats} />
            {desc.provenanceSource === "homage" && <OwnedHomages collectionId={contract} />}
            {stats && <AggregateStats stats={stats} />}
            <RecentMints seats={seats} collectionId={contract} tokenNoun={desc.tokenNoun} />
            <SeatGrid seats={seats} collectionId={contract} tokenNoun={desc.tokenNoun} />
          </div>
        </section>
      )}

      {tokens.length > 0 ? (
        <div className={s.sheets}>
          {tokens.map((t) => (
            <Link key={t.tokenId} href={`/mint/${contract}/${t.tokenId}`} prefetch={false}>
              <OptimizedImage src={t.imageUrl} alt={`${desc.name} #${t.tokenId}`} width={800} />
              <span>#{t.tokenId} <Icon name="arrow" /></span>
            </Link>
          ))}
        </div>
      ) : (
        <p className={s.empty}>No {desc.tokenNoun}s minted yet.</p>
      )}

      <div className={s.end}>
        {desc.artist ? (
          <Link href={desc.artist.href} className={s.text}>Artist page <Icon name="arrow" /></Link>
        ) : <span />}
        <a href={evmNowAddressUrl(desc.tokenContract?.address ?? desc.address, desc.chainId)}
          target="_blank" rel="noopener noreferrer" className={s.text}>
          Contract {shortAddress(desc.tokenContract?.address ?? desc.address)} <Icon name="open" />
        </a>
      </div>
    </div>
  )
}
