import { pageMetadata } from "@/lib/page-metadata"

const description =
  "Find an artist’s Foundation files and pin a copy."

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
