import Link from "next/link"
import type { Address } from "viem"
import { OptimizedImage } from "@/components/OptimizedImage"
import type { RenderRouterBatch } from "@/lib/collection-onchain"

/**
 * Batch view: one card per IBatchRenderRouter batch, shown instead of the
 * default token grid when the collection's renderer advertises the
 * interface (see isBatchRenderRouter). Each card is the batch's shared
 * artwork (rendered from its startId token) plus its label and id range;
 * the card links to the batch's own filtered token list.
 */
export function BatchGrid({
  collection,
  batches,
  images,
}: {
  collection: Address
  batches: RenderRouterBatch[]
  /** batch index -> image src, resolved via getCollectionToken(startId) by
   *  the page (a server read, so this component stays presentational). */
  images: Record<number, string>
}) {
  if (batches.length === 0) return null
  return (
    <div className="w-full">
      <div className="grid grid-cols-2 gap-[var(--gap)] sm:grid-cols-3">
        {batches.map((b) => {
          const count = Number(b.endId - b.startId) + 1
          const image = images[b.index]
          return (
            <Link
              key={b.index}
              prefetch={false}
              href={`/collections/${collection}/batch/${b.index}`}
              className="group min-w-0 space-y-2 [overflow-wrap:anywhere]"
            >
              <div className="relative aspect-square bg-surface">
                {image ? (
                  <OptimizedImage
                    src={image}
                    alt={b.label || `Batch ${b.index + 1}`}
                    width={600}
                    className="absolute inset-0 h-full w-full object-contain transition-opacity group-hover:opacity-80"
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <p className="text-sm text-gray-500 text-center">
                      No artwork yet
                    </p>
                  </div>
                )}
              </div>
              <div>
                <p className="font-medium group-hover:underline">
                  {b.label || `Batch ${b.index + 1}`}
                </p>
                <p className="text-sm text-gray-500 tabular-nums">
                  #{b.startId.toString()}–{b.endId.toString()} · {count} token{count === 1 ? "" : "s"}
                </p>
              </div>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
