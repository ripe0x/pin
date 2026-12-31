import { pageMetadata } from "@/lib/page-metadata"
import { ToolHeader, ToolPage } from "@/components/artist-page/ToolPage"
import { CatalogLanding } from "@/components/catalog/CatalogLanding"

export const metadata = pageMetadata({
  title: "Artist catalog",
  description: "A public record on Ethereum of the work an artist claims as theirs.",
  path: "/catalog",
})

export default function RecordHomePage() {
  return (
    <ToolPage>
      <ToolHeader title="Artist catalog">
        <p>
          A public record on Ethereum of the work you claim as yours.
        </p>
      </ToolHeader>

      <CatalogLanding />
    </ToolPage>
  )
}
