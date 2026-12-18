import { ToolHeader } from "@/components/artist-page/ToolPage"
import { CollectionDetail } from "../CollectionDetail"
import type { ReactNode } from "react"

/**
 * Generic "edition mint" collection layout: one artwork (or a batch grid),
 * many mints — the auction page's sticky-artwork-left / scrolling-panel-right
 * structure (see app/auction/[house]/[auctionId]/page.tsx), adapted for a
 * direct-sale collection instead of a bid. Selected by
 * lib/launch-descriptors.ts' layoutKind lookup, not hardcoded per address;
 * any collection can use it by pointing its descriptor's layoutKind at
 * "edition". Purely presentational — hero, mint instrument, and facts are
 * all passed in by the collection page, which owns every onchain read.
 */
export function EditionMintLayout({
  name,
  subtitle,
  byline,
  hero,
  grid,
  mintInstrument,
  description,
  history,
  about,
  facts,
}: {
  name: string
  /** The work's own title. When present it becomes the main heading and the
   *  collection name (`name`) moves above it as an eyebrow; when absent the
   *  collection name is the heading. For a piece titled apart from its
   *  collection (e.g. "Escape (blue)" in "abstracts"). */
  subtitle?: ReactNode
  byline: ReactNode
  /** The artwork: a single image, or a BatchGrid for a batch-editions launch. */
  hero: ReactNode
  grid?: boolean
  /** The mint CTA (MintCollectionCTA or equivalent). */
  mintInstrument: ReactNode
  /** The work's description, shown above the mint instrument (the auction
   *  page keeps its blurb high in the sidebar too). Omitted renders nothing. */
  description?: ReactNode
  /** Mint history (CollectionMintHistory or equivalent); renders its own
   *  section, or nothing when there are no mints yet. */
  history?: ReactNode
  about?: ReactNode
  facts: { label: string; value: ReactNode }[]
}) {
  return (
    <CollectionDetail artwork={hero} grid={grid}>
      <ToolHeader label={subtitle ? name : undefined} title={subtitle || name}>
        <p>{byline}</p>
      </ToolHeader>

      {description && <section className="text-base leading-relaxed">{description}</section>}
      {mintInstrument}
      {history}
      {about && <section className="text-sm leading-relaxed text-fg-muted">{about}</section>}

      <dl className="pnd-tool-section space-y-3 text-sm">
        {facts.map((f) => (
          <div key={f.label} className="flex items-baseline justify-between gap-4">
            <dt className="pnd-tool-label">{f.label}</dt>
            <dd className="text-right tabular-nums">{f.value}</dd>
          </div>
        ))}
      </dl>
    </CollectionDetail>
  )
}
