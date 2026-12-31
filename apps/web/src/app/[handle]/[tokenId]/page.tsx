import type { Metadata } from "next"
import { Suspense } from "react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { SITE_TITLE } from "@pin/shared"
import { Icon } from "@/components/artist-page/PageChrome"
import { MoreFromContractSection } from "@/components/auction/MoreFromContract"
import { PlayButton, WorkArt } from "@/components/discovery/PieceView"
import s from "@/components/discovery/pages.module.css"
import { MintEditionCTA } from "@/components/token/MintEditionCTA"
import { MuriPreservationSection } from "@/components/token/MuriBadge"
import { TokenMedia } from "@/components/token/TokenMedia"
import { shortAddress } from "@/lib/collection"
import { isCrawler } from "@/lib/crawler"
import { pageMetadata, shareImage, summary } from "@/lib/page-metadata"
import { getWork, parseWork, type WorkRecord } from "@/lib/work-record"
import { PLACEHOLDER } from "@/lib/work-media"
import { ArtistName, Edition, History, Market, OwnerTools, Ownership, UncreditedWork } from "./live"

type Params = Promise<{ handle: string; tokenId: string }>

/**
 * The page has two kinds of content.
 *
 * Artwork, title and artist come from one stored read (`getWork`) and are in
 * the first response. They survive a database outage.
 *
 * Everything else streams in behind its own Suspense boundary: auctions,
 * ownership and history (`live.tsx`). It is always read live, each part has a
 * deadline, and none of it can hold up or remove the artwork.
 */
async function load(params: Params) {
  const { handle, tokenId } = await params
  const ref = parseWork(handle, tokenId)
  const work = ref && await getWork(ref.contract, ref.tokenId)
  return work ? { ...ref, work } : null
}

const titleOf = (work: WorkRecord, tokenId: string) => work.title ?? `#${tokenId}`

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const found = await load(params)
  if (!found) return { title: "Token not found" }
  const { work, contract, tokenId } = found
  const name = titleOf(work, tokenId)
  const { creator } = work
  const title = creator ? `${name} by ${creator.name ?? shortAddress(creator.address)}` : name
  return pageMetadata({
    title,
    shareTitle: `${title} | ${SITE_TITLE}`,
    description: summary(work.description, title),
    path: `/${contract}/${tokenId}`,
    image: shareImage(work.media?.imageUrl),
  })
}

export default async function TokenPage({ params }: { params: Params }) {
  const found = await load(params)
  if (!found) notFound()
  const { work, contract, tokenId } = found
  const { creator } = work
  const title = titleOf(work, tokenId)
  const { imageUrl, animationUrl, programUrl, artworkSourceUrl } =
    work.media ?? { imageUrl: PLACEHOLDER, animationUrl: null, programUrl: null, artworkSourceUrl: null }
  const ref = { contract, tokenId }

  const art = (
    <div className={s.showpiece}>
      <div className={s.display}>
        {programUrl ? (
          <WorkArt
            work={{
              id: `${contract}:${tokenId}`, title, img: imageUrl, text: "",
              url: `/${contract}/${tokenId}`, visible: true, programUrl,
            }}
          />
        ) : (
          <TokenMedia imageUrl={imageUrl} animationUrl={animationUrl} previewUrl={work.previewUrl} title={title} />
        )}
      </div>
    </div>
  )

  // Link previews and search engines need what is stored. Live auction,
  // ownership and name lookups are for people.
  if (await isCrawler()) {
    return (
      <section className={s.split}>
        {art}
        <div className={s.copy}>
          <h1>{title}</h1>
          {creator && <Link href={`/artist/${creator.address}`}>{creator.name ?? shortAddress(creator.address)}</Link>}
          {work.description && <p className={s.about}>{work.description}</p>}
        </div>
      </section>
    )
  }

  return (
    <>
      <section className={s.split}>
        {art}

        <div className={s.copy}>
          <Link prefetch={false} href="/works" className={s.back}><Icon name="arrow" angle={180} /> All works</Link>
          <h1>{title}</h1>
          {creator ? (
            <Link prefetch={false} href={`/artist/${creator.address}`} className={s.credit}>
              <ArtistName creator={creator} /> <Icon name="arrow" />
            </Link>
          ) : (
            <Suspense fallback={null}><UncreditedWork {...ref} /></Suspense>
          )}
          {work.isErc1155 && <Suspense fallback={null}><Edition {...ref} /></Suspense>}
          {work.description && (
            <p className={s.about} data-long={work.description.length > 600 || undefined}>
              {work.description}
            </p>
          )}
          {programUrl && (
            <div className={s.playing}>
              <span>Onchain program</span>
              <PlayButton />
            </div>
          )}

          <Suspense fallback={null}>
            <Market {...ref} title={title} creator={creator?.address} isErc1155={work.isErc1155} />
          </Suspense>
          {/* Live mint: Mint protocol (mint.vv.xyz) editions, while the 24h
              window is open. The contract enforces the real close. */}
          {work.isMint && work.mintTime != null && (
            <div className={s.market}>
              <MintEditionCTA contract={contract as `0x${string}`} tokenId={tokenId} mintTime={work.mintTime} />
            </div>
          )}

          <div className={s.rows}>
            {/* ERC1155 has no single owner. */}
            {!work.isErc1155 && <Suspense fallback={null}><Ownership {...ref} /></Suspense>}
            <details className={s.details}>
              <summary className={s.row}>
                Provenance · Token #{tokenId} <Icon name="plus" />
              </summary>
              <div>
                <Suspense fallback={<p className={s.row}>Loading history…</p>}>
                  <History {...ref} isErc1155={work.isErc1155} />
                </Suspense>
                <a href={`https://evm.now/address/${contract}`} target="_blank" rel="noopener noreferrer" className={s.row}>
                  <span>Artwork contract · {work.isErc1155 ? "ERC1155" : "ERC721"}</span>
                  <span>{shortAddress(contract)} <Icon name="open" /></span>
                </a>
                {work.metadataSourceUrl && (
                  <a href={work.metadataSourceUrl} target="_blank" rel="noopener noreferrer" className={s.row}>
                    Metadata <Icon name="open" />
                  </a>
                )}
                {artworkSourceUrl && (
                  <a href={artworkSourceUrl} target="_blank" rel="noopener noreferrer" className={s.row}>
                    Artwork file <Icon name="open" />
                  </a>
                )}
              </div>
            </details>
          </div>

          {/* Onchain preservation overlay (MURI), for registered tokens. */}
          {work.muri && <div className={s.legacy}><MuriPreservationSection overlay={work.muri} /></div>}

          <Suspense fallback={null}><OwnerTools {...ref} creator={creator?.address ?? ""} /></Suspense>
        </div>
      </section>

      {creator && (
        <Suspense fallback={null}>
          <MoreFromContractSection
            contract={contract}
            creator={creator.address}
            creatorDisplay={creator.name ?? shortAddress(creator.address)}
            excludeTokenId={tokenId}
          />
        </Suspense>
      )}
    </>
  )
}
