import { pageMetadata } from "@/lib/page-metadata"
import { ToolHeader, ToolPage } from "@/components/artist-page/ToolPage"
import { CatalogLanding } from "@/components/catalog/CatalogLanding"

export const metadata = pageMetadata({
  title: "Artist catalog",
  description: "Public onchain catalog where an artist can publish the contracts, tokens, and token ranges that belong in their catalog.",
  path: "/catalog",
})

export default function RecordHomePage() {
  return (
    <ToolPage>
      <ToolHeader label="Artist catalog" title="Your onchain artist catalog">
        <p>
          A public catalog of the contracts, tokens, and token ranges
          you want associated with your work. It is generic public
          infrastructure: anyone can index it, no platform owns it.
        </p>
      </ToolHeader>

      <CatalogLanding />

      <div className="pnd-tool-section space-y-3">
        <h2 className="pnd-tool-heading">What does the catalog mean?</h2>
        <p className="text-sm text-gray-600">
          Adding a pointer means: <em>this artist address added this
          pointer to its public catalog.</em> It does not prove
          authorship, ownership, or endorsement. Downstream tools
          interpret what each pointer means.
        </p>
        <p className="text-sm text-gray-600">
          You can declare:
        </p>
        <ul className="text-sm text-gray-600 space-y-1 list-disc pl-5">
          <li>Whole contracts that belong in your catalog</li>
          <li>Single tokens on contracts (e.g. specific 1/1s)</li>
          <li>Token ranges (e.g. a drop you shipped)</li>
        </ul>
      </div>
    </ToolPage>
  )
}
