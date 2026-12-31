import { pageMetadata } from "@/lib/page-metadata"

const description =
  "Mint a new token on your Manifold contract with a file hash and backup links stored onchain."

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
