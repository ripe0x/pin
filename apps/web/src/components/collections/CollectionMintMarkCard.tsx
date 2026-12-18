/**
 * Provenance display for a token's Mint Mark — fully DERIVED, matching the
 * onchain renderers: sequential token id IS the mint order; First/Final
 * derive from the id against the live minted count and supply cap alone
 * (thin-token rearchitecture §7.6: the token no longer carries a lifecycle
 * status to derive Final from — a reopened window can no longer retract
 * it). Framed as provenance, never as rarity: no rank, no score, no floor.
 */

export function CollectionMintMarkCard({
  mintOrder,
  seed,
  supplyCap,
  minted,
}: {
  /** Sequential: the token id (== mint order). Null for pooled ids. */
  mintOrder: number | null
  seed: `0x${string}` | null
  supplyCap: bigint
  minted: bigint
}) {
  const isFirst = mintOrder === 1
  const isFinal =
    mintOrder !== null && supplyCap > 0n && minted === supplyCap && BigInt(mintOrder) === minted
  return (
    <div className="pnd-tool-section space-y-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-lg font-medium">
          Mint Mark
        </span>
        <span className="text-sm text-gray-500">· onchain provenance</span>
      </div>
      <dl className="space-y-3">
        {mintOrder !== null && (
          <Row label="Mint order" value={`#${mintOrder} in the collection`} />
        )}
        {seed && <Row label="Seed" value={`${seed.slice(0, 10)}…${seed.slice(-8)}`} />}
        {(isFirst || isFinal) && (
          <div className="flex flex-wrap gap-2">
            {isFirst && <Badge>First mint of the collection</Badge>}
            {isFinal && <Badge>Final mint of the collection</Badge>}
          </div>
        )}
      </dl>
    </div>
  )
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="text-sm flex items-baseline justify-between gap-4">
      <dt className="pnd-tool-label">{label}</dt>
      <dd className="tabular-nums text-right">{value}</dd>
    </div>
  )
}

function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-block px-2 py-1 text-sm bg-surface-muted">
      {children}
    </span>
  )
}
