import { pageMetadata } from "@/lib/page-metadata"

const description =
  "Independent artist infrastructure for Ethereum. Artist owned auctions, contracts, and sites."

export const metadata = pageMetadata({
  title: "About",
  description,
  path: "/about",
})

export default function AboutLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return children
}
