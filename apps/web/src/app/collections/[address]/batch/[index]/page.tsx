import { ToolPage } from "@/components/artist-page/ToolPage"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { isAddress, type Address } from "viem"
import { OptimizedImage } from "@/components/OptimizedImage"
import {
  getCollection,
  getCollectionToken,
  getRouterBatches,
  isBatchRenderRouter,
} from "@/lib/collection-onchain"
import { PND_CHAIN_ID, evmNowAddressUrl } from "@/lib/collection"

/**
 * A batch's filtered token list: every minted token in [startId, endId],
 * reached from a BatchGrid card. Every token in a batch shares the same
 * artwork (docs/pnd-surface-second-launch.md), so this fetches the
 * artwork ONCE (getCollectionToken(startId), already cached) and reuses
 * it as the thumbnail for every id in the range — no per-token tokenURI
 * read, matching the repo's RPC discipline for a page that can list up
 * to a batch's full size.
 */

type Params = Promise<{ address: string; index: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { address } = await params
  if (!isAddress(address)) return { title: "Batch" }
  const c = await getCollection(address as Address)
  return { title: c ? `${c.name}: batch` : "Batch" }
}

export default async function BatchPage({ params }: { params: Params }) {
  const { address, index: indexRaw } = await params
  if (!isAddress(address)) notFound()
  const addr = address as Address
  const index = Number(indexRaw)
  if (!Number.isInteger(index) || index < 0) notFound()

  const c = await getCollection(addr)
  if (!c) notFound()
  const isRouter = await isBatchRenderRouter(c.renderer)
  if (!isRouter) notFound()

  const batches = await getRouterBatches(c.renderer)
  const batch = batches[index]
  if (!batch) notFound()

  const startToken = await getCollectionToken(addr, batch.startId)
  const image = startToken?.image ?? ""

  const lastMinted = batch.endId < c.minted ? batch.endId : c.minted
  const ids: bigint[] = []
  if (lastMinted >= batch.startId) {
    for (let id = batch.startId; id <= lastMinted; id++) ids.push(id)
  }

  return (
    <ToolPage width="full">
      <nav aria-label="Breadcrumb" className="pnd-tool-label">
        <Link href={`/collections/${addr}`} className="hover:text-fg">
          ← {c.name}
        </Link>
      </nav>
      <header className="space-y-3">
        <h1 className="pnd-tool-title">
          {batch.label || `Batch ${index + 1}`}
        </h1>
        <p className="pnd-tool-label">
          #{batch.startId.toString()}–{batch.endId.toString()} ·{" "}
          <a
            href={evmNowAddressUrl(batch.renderer, PND_CHAIN_ID)}
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-fg"
          >
            renderer {batch.renderer.slice(0, 6)}…{batch.renderer.slice(-4)}
          </a>
        </p>
      </header>

      {ids.length === 0 ? (
        <p className="pnd-tool-label">
          Nothing minted in this batch yet.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-[var(--gap)] sm:grid-cols-4 lg:grid-cols-6">
          {ids.map((id) => (
            <Link
              key={id.toString()}
              prefetch={false}
              href={`/collections/${addr}/${id.toString()}`}
              className="group min-w-0 space-y-2"
            >
              <div className="relative aspect-square bg-gray-100">
                {image ? (
                  <OptimizedImage
                    src={image}
                    alt={`Token #${id.toString()}`}
                    width={400}
                    className="absolute inset-0 h-full w-full object-contain transition-opacity group-hover:opacity-80"
                  />
                ) : null}
              </div>
              <p className="text-sm tabular-nums group-hover:underline">
                #{id.toString()}
              </p>
            </Link>
          ))}
        </div>
      )}
    </ToolPage>
  )
}
