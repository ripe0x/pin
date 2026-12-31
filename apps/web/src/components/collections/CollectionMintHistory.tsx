/**
 * Mint history for a collection, newest first, batched by (holder, block).
 * Styled to match the auction page's bid-history list. Sequential-mode
 * collections show the reconstructed history; Pooled-mode collections have no
 * such reconstruction available from a web-safe read (see
 * getCollectionMintHistory's doc comment in lib/collection-onchain.ts), so
 * this renders the "not available" notice instead.
 */
import { type CollectionMintHistoryResult } from "@/lib/collection-onchain"
import { evmNowAddressUrl, evmNowTxUrl } from "@/lib/collection"
import { ArtistName } from "@/components/collections/homage/ArtistName"

/** "3h ago", "2d ago", etc. — coarse, computed at render for a mint feed. */
function formatRelativeTime(unixSeconds: number, nowSeconds: number): string {
  const diff = Math.max(0, nowSeconds - unixSeconds)
  if (diff < 60) return "just now"
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86_400) return `${Math.floor(diff / 3600)}h ago`
  if (diff < 2_592_000) return `${Math.floor(diff / 86_400)}d ago`
  if (diff < 31_536_000) return `${Math.floor(diff / 2_592_000)}mo ago`
  return `${Math.floor(diff / 31_536_000)}y ago`
}

export function CollectionMintHistory({
  history,
  collection,
  chainId,
}: {
  collection: `0x${string}`
  history: CollectionMintHistoryResult
  chainId: number
}) {
  if (history.unsupported === "pooled") {
    return (
      <section className="pnd-tool-section">
        <h2 className="pnd-tool-heading mb-4">
          Mint history
        </h2>
        <p className="text-sm text-gray-500 leading-relaxed">
          Mint history is unavailable here.{" "}
          <a className="underline" href={evmNowAddressUrl(collection, chainId)} target="_blank" rel="noopener noreferrer">
            View contract ↗
          </a>
        </p>
      </section>
    )
  }

  const entries = history.entries
  if (entries.length === 0) return null
  const now = Math.floor(Date.now() / 1000)

  return (
    <section className="pnd-tool-section">
      <h2 className="pnd-tool-heading mb-4">
        Mint history
      </h2>
      <ol className="space-y-2">
        {entries.map((e, i) => {
          const last = e.firstTokenId + BigInt(e.count) - 1n
          const range = e.count === 1 ? `#${e.firstTokenId}` : `#${e.firstTokenId}–#${last}`
          return (
            <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
              <a
                href={evmNowAddressUrl(e.holder, chainId)}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 truncate text-fg-muted hover:opacity-70 transition-opacity"
              >
                <ArtistName address={e.holder} />
              </a>
              <span className="flex flex-wrap items-baseline gap-3">
                <span className="tabular-nums text-fg">
                  {range}
                  {e.count > 1 ? ` · ${e.count}` : ""}
                </span>
                {e.timestamp !== null && (
                  <span className="tabular-nums text-gray-400">{formatRelativeTime(e.timestamp, now)}</span>
                )}
                <a
                  href={evmNowTxUrl(e.txHash, chainId)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-gray-400 underline hover:text-fg"
                >
                  tx ↗
                </a>
              </span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
