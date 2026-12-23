import { pageMetadata } from "@/lib/page-metadata"

const description =
  "Mint a new token whose media is preserved onchain: multiple fallback links plus an integrity hash, so the artwork stays verifiable even if a source goes offline."

export const metadata = pageMetadata({
  title: "Preserve onchain",
  description,
  path: "/muri",
})

export default function MuriLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return children
}
