import type { ReactNode } from "react"
import type { Metadata } from "next"
import manifest from "@/lib/docs/manifest.json"
import { DocsSidebar } from "./DocsSidebar"
import "./docs.css"

export const metadata: Metadata = {
  title: {
    default: "PND protocol reference",
    template: "%s | PND protocols",
  },
  description:
    "API reference for PND Surface V1 and V2 collections, Auctions, and Catalog: contracts, addresses, concepts, and integration guides.",
}

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="pnd-tools doc-shell">
      <DocsSidebar manifest={manifest} />
      {children}
    </div>
  )
}
