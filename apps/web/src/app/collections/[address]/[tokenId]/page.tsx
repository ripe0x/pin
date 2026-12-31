import { CollectionDetail } from "@/components/collections/CollectionDetail"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { isAddress, type Address } from "viem"
import { TokenStage } from "@/components/token/TokenStage"
import { CopyAddressButton } from "@/components/CopyAddressButton"
import { CollectionMintMarkCard } from "@/components/collections/CollectionMintMarkCard"
import { HomageTokenDetail } from "@/components/collections/homage/HomageTokenDetail"
import { getCollection, getCollectionToken, type CollectionTokenView } from "@/lib/collection-onchain"
import { pageMetadata, shareImage } from "@/lib/page-metadata"
import { detectHomageMinter } from "@/lib/homage/detect.server"
import { parseHomageFacts, extractHomageGround } from "@/lib/homage/token-facts"
import { getPunkImageSvg } from "@/lib/homage/punk-image.server"
import { getOnchainPfpSrc } from "@/lib/homage/pfp.server"
import { type Collection, PND_CHAIN_ID, evmNowAddressUrl, ipfsToHttp, shortAddress } from "@/lib/collection"
// A homage token detail wears the same terminal skin as the collection + redeem pages.
import "@/components/mint/homage-gallery/homage-gallery.css"
import "../homage-skin.css"

type Params = Promise<{ address: string; tokenId: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { address, tokenId } = await params
  if (!isAddress(address)) return { title: "Token" }
  if (!/^\d+$/.test(tokenId)) return { title: "Token" }
  const [c, t] = await Promise.all([
    getCollection(address as Address, "display"),
    getCollectionToken(address as Address, BigInt(tokenId)),
  ])
  const title = c ? tokenTitle(c, t, tokenId) : `Token #${tokenId}`
  return pageMetadata({
    title,
    description: c ? `${title}, from ${c.name} on PND.` : `${title} on PND.`,
    path: `/collections/${address}/${tokenId}`,
    image:
      shareImage(t?.image, `/api/media/renderer/${address}/${tokenId}`) ??
      shareImage(c?.cover, `/api/media/collection/${address}`),
  })
}

/** The work's own name where its metadata gives one, as on its artist's page. */
function tokenTitle(c: Collection, t: CollectionTokenView | null, id: string) {
  return t?.name || `${c.name} #${id}`
}

export default async function CollectionTokenPage({ params }: { params: Params }) {
  const { address, tokenId: tokenIdStr } = await params
  if (!isAddress(address)) notFound()
  const addr = address as Address
  let tokenId: bigint
  try {
    tokenId = BigInt(tokenIdStr)
  } catch {
    notFound()
  }

  const [t, c] = await Promise.all([getCollectionToken(addr, tokenId!), getCollection(addr, "display")])
  if (!t || !c) notFound()

  const id = tokenId!
  const prevId = id > 1n ? id - 1n : null
  const nextId = id < c.minted ? id + 1n : null
  const hasLiveDoc = !!t.animationUrl && t.animationUrl.startsWith("data:text/html")

  // Executable code + deps for the offchain parity render. No onchain
  // work registry exists any more (GenerativeRenderer/ScriptyRenderer were
  // removed), so c.work is always empty today and the parity live render
  // never engages; live works still show through their tokenURI document
  // (liveHref). Kept for a future parity source.
  const hasWork = c.work.code.length > 0
  // A genuine per-token capture (RenderAssets), as opposed to the
  // collection-level cover falling through as a generic placeholder —
  // gates whether Image mode has anything distinct from Live to show.
  const hasCapture = !!t.artwork && t.artwork !== c.cover

  // A homage token gets the bespoke, terminal-skinned detail: the derived work
  // beside the punk it came from. The token id IS the punk id (the minter mints
  // into the punk's own slot), so it drives both the source-punk image and the
  // cryptopunks.app link. Everything else (generic collections) keeps the
  // standard record chrome below.
  const homageMinter = await detectHomageMinter(addr, PND_CHAIN_ID)
  if (homageMinter) {
    const punkId = id <= 9999n ? Number(id) : -1
    const [punkImageSrc, onchainPfpSrc] = await Promise.all([
      getPunkImageSvg(punkId),
      getOnchainPfpSrc(c.renderer, punkId),
    ])
    return (
      <div className="dark homage-terminal collection-homage-skin min-h-screen">
        <HomageTokenDetail
          collection={addr}
          tokenId={id}
          owner={t.owner}
          art={t.image}
          punkImageSrc={punkImageSrc}
          punkBg={extractHomageGround(t.image)}
          facts={parseHomageFacts(t.tokenURI)}
          seed={t.seed}
          renderer={c.renderer}
          isRendererLocked={c.isRendererLocked}
          onchainPfpSrc={onchainPfpSrc}
        />
      </div>
    )
  }

  return (
    <CollectionDetail
      artwork={
        <TokenStage
          imageUrl={ipfsToHttp(t.image)}
          animationUrl={t.animationUrl ? ipfsToHttp(t.animationUrl) : null}
          title={tokenTitle(c, t, id.toString())}
          liveHref={hasLiveDoc ? `/collections/${addr}/${id.toString()}/live` : null}
          work={hasWork ? c.work : null}
          seed={t.seed}
          collection={addr}
          tokenId={id.toString()}
          hasCapture={hasCapture}
        />
      }
    >
      <nav aria-label="Collection" className="flex flex-wrap items-baseline justify-between gap-4 text-sm text-gray-500">
        <span>
          <Link href="/collections" className="underline hover:text-fg">
            Releases
          </Link>{" "}
          /{" "}
          <Link href={`/collections/${addr}`} className="underline hover:text-fg">
            {c.name}
          </Link>
        </span>
        <span className="flex shrink-0 items-baseline gap-3 tabular-nums">
          {prevId !== null ? (
            <Link
              href={`/collections/${addr}/${prevId.toString()}`}
              className="underline hover:text-fg"
            >
              ← #{prevId.toString()}
            </Link>
          ) : (
            <span className="text-gray-400">← first</span>
          )}
          {nextId !== null ? (
            <Link
              href={`/collections/${addr}/${nextId.toString()}`}
              className="underline hover:text-fg"
            >
              #{nextId.toString()} →
            </Link>
          ) : (
            <span className="text-gray-400">latest →</span>
          )}
        </span>
      </nav>

      <header className="space-y-3">
        <h1 className="pnd-tool-title">
          {tokenTitle(c, t, id.toString())}
        </h1>
        <p className="pnd-tool-label">
          {t.owner ? (
            <>
              Held by{" "}
              <a
                href={evmNowAddressUrl(t.owner, PND_CHAIN_ID)}
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-fg"
              >
                {shortAddress(t.owner)} ↗
              </a>
            </>
          ) : (
            "Owner unknown"
          )}
        </p>
      </header>

      <CollectionMintMarkCard
        mintOrder={t.mintOrder}
        seed={null /* the dedicated Seed card below shows it in full */}
        supplyCap={c.cfg.supplyCap}
        minted={c.minted}
      />

      {t.seed && (
        <div className="pnd-tool-section space-y-3">
          <div className="flex">
            <span className="pnd-tool-label">
              Seed
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-mono break-all text-fg-muted">{t.seed}</span>
            <CopyAddressButton address={t.seed} />
          </div>
        </div>
      )}

      <section className="pnd-tool-section space-y-3 text-sm">
        <TokenFact label="Collection" value={c.name} />
        <TokenFact label="Standard" value="ERC721" />
        <TokenFact
          label="Renderer"
          value={c.isRendererLocked ? "Renderer address locked" : "Changeable by the owner"}
        />
        <div className="pt-1">
          <a
            href={evmNowAddressUrl(addr, PND_CHAIN_ID)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-gray-500 underline hover:text-fg"
          >
            View contract ↗
          </a>
        </div>
        <p className="pt-2 text-sm text-gray-500 leading-relaxed">
          The token stores its seed onchain. The collection’s renderer determines how it looks.
        </p>
        {hasWork && (
          <p className="pt-1 text-sm text-gray-500 leading-relaxed">
            Rendered live from the onchain seed. The static image is a
            refreshable capture, not the artwork.
          </p>
        )}
      </section>
    </CollectionDetail>
  )
}

function TokenFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="pnd-tool-label">{label}</span>
      <span className="tabular-nums text-right">{value}</span>
    </div>
  )
}
