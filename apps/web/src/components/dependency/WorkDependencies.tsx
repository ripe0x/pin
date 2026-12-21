import Link from "next/link"
import type { TokenRef } from "@/lib/onchain-discovery"
import { sql } from "@/lib/db"

const platforms: Record<string, string> = {
  "fnd-shared": "Foundation · shared contract",
  "fnd-collection": "Foundation",
  "srv2-shared": "SuperRare · shared contract",
  manifold: "Manifold",
  mint: "Mint",
  tl: "Transient Labs",
  transient: "Transient Labs",
  sovereign: "Found through a PND auction",
}

// Group the same unburned references the work list uses. A platform match
// or Catalog declaration doesn't establish who controls a contract.
export async function WorkDependencies({
  address,
  refs,
}: {
  address: string
  refs: readonly TokenRef[]
}) {
  const groups = new Map<string, { source: string; tokens: Set<string> }>()
  for (const ref of refs) {
    const contract = ref.contract.toLowerCase()
    const group = groups.get(contract) ?? {
      source: platforms[ref.platform] ?? ref.platform,
      tokens: new Set<string>(),
    }
    group.tokens.add(ref.tokenId)
    groups.set(contract, group)
  }
  if (!groups.size) return null

  const identities = sql ? await sql<{ address: string; name: string | null }[]>`
    SELECT address, name FROM contract_identity WHERE address = ANY(${[...groups.keys()]}::text[])
  `.catch(() => []) : []
  const names = new Map(identities.map(row => [row.address, row.name]))

  return (
    <ul className="divide-y divide-gray-200 text-sm">
      {[...groups].sort((a, b) => b[1].tokens.size - a[1].tokens.size).map(([contract, group]) => (
        <li key={contract} className="flex items-center justify-between flex-wrap gap-3 py-3">
          <div className="min-w-0 space-y-1">
            <p className="break-words">{names.get(contract) && <>{names.get(contract)} · </>}{group.source}</p>
            <a href={`https://evm.now/address/${contract}`} target="_blank" rel="noreferrer"
              className="font-mono text-xs break-all underline" aria-label={`Inspect contract ${contract}`}>
              {contract} ↗
            </a>
          </div>
          <Link href={`/studio/${address}?contract=${contract}`} prefetch={false} className="underline">
            {group.tokens.size} {group.tokens.size === 1 ? "work" : "works"} →
          </Link>
        </li>
      ))}
    </ul>
  )
}
