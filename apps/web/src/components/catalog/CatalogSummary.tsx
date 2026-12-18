export function CatalogSummary({
  contracts,
  tokens,
  ranges,
}: {
  contracts: number
  tokens: number
  ranges: number
}) {
  const total = contracts + tokens + ranges
  if (total === 0) return null
  return (
    <div className="pnd-tool-label tabular-nums">
      <strong className="font-medium text-fg">{total}</strong>{" "}
      {total === 1 ? "entry" : "entries"} declared
    </div>
  )
}
