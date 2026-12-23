import type { Metadata } from "next"
import { pageMetadata, shareImage, summary } from "@/lib/page-metadata"
import Link from "next/link"
import { notFound } from "next/navigation"
import { OptimizedImage } from "@/components/OptimizedImage"
import { Icon } from "@/components/artist-page/PageChrome"
import { PieceArt, PlayButton } from "@/components/discovery/PieceView"
import { LifecyclePanelSlot } from "@/components/mint/mint-slots"
import { TokenAttributes } from "@/components/mint/TokenAttributes"
import { MetadataDrawer } from "@/components/mint/MetadataDrawer"
import { HomageProvenance } from "@/components/mint/HomageProvenance"
import { getCollectionTokens, getMintSnapshot, getPieceToken } from "@/lib/mint-onchain"
import { getHomageProvenance, type HomageActivityEntry } from "@/lib/homage-queries"
import { resolveMintCollection } from "@/lib/mint-collections"
import { evmNowAddressUrl, shortAddress } from "@/lib/collection"
import { mintLine } from "@/lib/discovery"
import s from "@/components/discovery/pages.module.css"

type Params = Promise<{ contract: string; tokenId: string }>

// Token id 0 is legitimate (Homage: tokenId == punkId, ids run 0..9999); a
// collection with no token 0 (Vouch) just fails the read and 404s as before.
function parseTokenId(raw: string): bigint | null {
  if (!/^\d+$/.test(raw)) return null
  return BigInt(raw)
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { contract, tokenId } = await params
  const desc = resolveMintCollection(contract)
  const id = parseTokenId(tokenId)
  if (!desc || id === null) return { title: "Token" }
  const piece = await getPieceToken(desc, id)
  const title = piece?.name ?? `${desc.name} #${tokenId}`
  return pageMetadata({
    title,
    description: summary(desc.description, `${title} by ${desc.artist?.name ?? "the artist"} on PND.`),
    path: `/mint/${desc.slug}/${id}`,
    image: shareImage(piece?.imageUrl),
  })
}

export default async function MintPiecePage({ params }: { params: Params }) {
  const { contract, tokenId } = await params
  const desc = resolveMintCollection(contract)
  if (!desc) notFound()
  const id = parseTokenId(tokenId)
  if (id === null) notFound()

  // Provenance is descriptor-driven (`provenanceSource`), never hardcoded to a
  // slug; it reads from the indexer and the section is omitted when the read
  // returns no rows or fails (null).
  const [piece, snapshot, provenance, tokens] = await Promise.all([
    getPieceToken(desc, id),
    getMintSnapshot(desc),
    desc.provenanceSource === "homage"
      ? getHomageProvenance(desc.address, id.toString())
      : Promise.resolve([] as HomageActivityEntry[]),
    getCollectionTokens(desc).catch(() => []),
  ])
  if (!piece) notFound()

  const title = piece.name ?? `${desc.name} #${tokenId}`
  const line = mintLine(snapshot, Math.floor(Date.now() / 1000))
  // The NFT contract this token lives on: Homage's separate pooled
  // collection, not the mint engine `desc.address` resolves to.
  const tokenContract = desc.tokenContract?.address ?? desc.address
  const at = tokens.findIndex((t) => t.tokenId === piece.tokenId)
  const nearby = tokens.slice(Math.max(0, at - 4), Math.max(0, at - 4) + 8)
  const noun = desc.tokenNoun.charAt(0).toUpperCase() + desc.tokenNoun.slice(1)

  return (
    <section className={`${s.split} ${s.dark}`}>
      <div className={s.showpiece}>
        <PieceArt key={piece.tokenId} image={piece.imageUrl} program={piece.animationUrl} title={title} />
        {nearby.length > 1 && (
          <nav className={s.strip} aria-label={`More from ${desc.name}`}>
            {nearby.map((t) => (
              <Link key={t.tokenId} href={`/mint/${contract}/${t.tokenId}`} prefetch={false}
                aria-current={t.tokenId === piece.tokenId ? "page" : undefined}>
                <OptimizedImage src={t.imageUrl} alt={`${desc.name} #${t.tokenId}`} width={200} />
              </Link>
            ))}
          </nav>
        )}
      </div>
      <div className={s.copy}>
        <Link href={`/mint/${contract}`} className={s.back}><Icon name="arrow" angle={180} /> {desc.name}</Link>
        <h1>{title}</h1>
        {desc.artist && (
          <Link href={desc.artist.href} className={s.credit}>
            <bdi>{desc.artist.name}</bdi> <Icon name="arrow" />
          </Link>
        )}
        {piece.description && <p className={s.about}>{piece.description}</p>}
        <div className={s.playing}>
        <span>{noun} #{piece.tokenId}</span>
        {piece.animationUrl && piece.imageUrl && <PlayButton />}
        </div>
        {/* Per-collection lifecycle panel (2.6): rendered from the registry
            keyed by the descriptor, not hardcoded to Vouch's seat shape. */}
        {desc.lifecyclePanel && (
          <div className={s.legacy}>
            <LifecyclePanelSlot
              panelKey={desc.lifecyclePanel}
              collectionId={contract}
              tokenId={piece.tokenId}
              owner={piece.owner}
              active={piece.active}
              expiresAt={piece.expiresAt}
              freshnessBps={piece.freshnessBps}
              priceWei={snapshot.priceWei}
            />
          </div>
        )}
        <Link href={`/mint/${contract}`} className={s.row}>
          All works in {desc.name} <Icon name="arrow" />
        </Link>
        {piece.owner && (
          <Link href={`/artist/${piece.owner}`} className={s.row}>
            <span>Owner</span><span>{shortAddress(piece.owner)}</span>
          </Link>
        )}
        <details className={s.details}>
          <summary className={s.row}>Playback &amp; provenance <Icon name="plus" /></summary>
          <div className={s.legacy}>
            <TokenAttributes metadata={piece.metadata} />
            {/* Indexer-backed provenance timeline (mint phase, transfers,
                redeems, re-mints). Renders nothing until indexing is live. */}
            <HomageProvenance entries={provenance ?? []} />
            <MetadataDrawer rawTokenUri={piece.rawTokenUri} metadata={piece.metadata} />
          </div>
        </details>
        <a href={evmNowAddressUrl(tokenContract, desc.chainId)} target="_blank" rel="noopener noreferrer" className={s.row}>
          <span>Contract · Fully onchain</span><span>{shortAddress(tokenContract)} <Icon name="open" /></span>
        </a>
        <small>{line.count} · {line.state}</small>
      </div>
    </section>
  )
}
