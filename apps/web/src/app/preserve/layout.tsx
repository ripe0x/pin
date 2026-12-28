import { pageMetadata } from "@/lib/page-metadata"

const description =
  "Pin your collected and created NFTs to IPFS so the artwork stays available even if the original gateway disappears."

export const metadata = pageMetadata({
  title: "Preserve",
  description,
  path: "/preserve",
})

export default function PreserveLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return children
}
