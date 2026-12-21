import { ToolHeader, ToolPage } from "@/components/artist-page/ToolPage"
import type { Metadata } from "next"

const TITLE = "Cancel marketplace listings"
const DESCRIPTION =
  "How the bulk delist tool works across Foundation and SuperRare, which listings it can cancel, and what the tool costs (gas only, no fees)."

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  openGraph: { title: TITLE, description: DESCRIPTION, type: "website" },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
  },
}

export default function DelistGuidePage() {
  return (
    <ToolPage as="article">
      <ToolHeader title="Cancel marketplace listings">
        <p>Choose the Foundation or SuperRare listings to cancel. The number of signatures depends on your wallet and how many listings you select.</p>
        <a href="/delist" className="underline">Review listings →</a>
      </ToolHeader>

      <section className="pnd-tool-section space-y-4">
        <h2 className="pnd-tool-heading">
          What it cancels
        </h2>
        <p className="text-base text-fg-muted leading-relaxed">
          You can cancel the following listings.
        </p>
        <ul className="text-base text-fg-muted leading-relaxed list-disc pl-6 space-y-2">
          <li>
            Foundation reserve auctions that have not received a bid
            (Foundation only allows cancelling before the first bid
            arrives).
          </li>
          <li>Foundation buy-now listings.</li>
          <li>SuperRare V2 auctions.</li>
        </ul>
      </section>

      <section className="pnd-tool-section space-y-4">
        <h2 className="pnd-tool-heading">
          What you sign
        </h2>
        <p className="text-base text-fg-muted leading-relaxed">
          Each cancellation calls a marketplace contract. Wallets that support batching can group multiple calls in a signature. Large selections may need several batches. With other wallets, you sign each cancellation separately.
        </p>
      </section>

      <section className="pnd-tool-section space-y-4">
        <h2 className="pnd-tool-heading">
          What it costs
        </h2>
        <p className="text-base text-fg-muted leading-relaxed">
          Gas only. The tool charges no fees. It does not touch your
          NFTs or your ETH. Every cancel is signed by your wallet and
          sent directly to the marketplace contract.
        </p>
      </section>

      <section className="pnd-tool-section space-y-4">
        <h2 className="pnd-tool-heading">
          What gets refunded
        </h2>
        <p className="text-base text-fg-muted leading-relaxed">
          The NFT returns to your wallet once the cancel transaction
          confirms. For Foundation reserve auctions, since only
          zero-bid auctions are cancellable, no bidder refund is
          involved. For SuperRare V2 auctions and Foundation buy-now
          listings, cancelling restores the NFT and removes the
          listing record without affecting anyone else.
        </p>
      </section>

      <section className="pnd-tool-section space-y-4">
        <h2 className="pnd-tool-heading">
          Previewing without connecting
        </h2>
        <p className="text-base text-fg-muted leading-relaxed">
          You can paste any address or ENS name into{" "}
          <a
            href="/delist"
            className="underline hover:text-fg transition-colors"
          >
            /delist
          </a>{" "}
          and see what is currently listed. The data comes from public
          onchain reads, so anyone can verify their own work, or
          another artist&rsquo;s, without signing in. Cancelling
          requires connecting the wallet that owns the listings.
        </p>
      </section>

      <section className="pnd-tool-section space-y-4">
        <h2 className="pnd-tool-heading">
          What happens if this site goes away
        </h2>
        <p className="text-base text-fg-muted leading-relaxed">
          You can still cancel a listing from the listing wallet using a block explorer
          or any wallet&rsquo;s contract-interaction view. This tool
          is a convenience layer that finds the right contracts and
          batches the calls. It is not in the path of the
          transaction.
        </p>
      </section>
    </ToolPage>
  )
}
