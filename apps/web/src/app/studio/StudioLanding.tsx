"use client"

import { useEffect } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useAccount } from "wagmi"
import { WalletButton } from "@/components/WalletButton"
import { DependencyScanForm } from "@/components/dependency/DependencyScanForm"
import { studioToolHref } from "@/lib/studio-tools"
import { ToolHeader, ToolPage } from "@/components/artist-page/ToolPage"

export function StudioLanding({ tool }: { tool?: "collections" | "create" | "auctions" }) {
  const router = useRouter()
  const { address, isConnected } = useAccount()
  useEffect(() => {
    if (isConnected && address) router.replace(studioToolHref(address, tool))
  }, [isConnected, address, tool, router])

  const sales = tool === "auctions"
  return (
    <ToolPage>
      <ToolHeader title={sales ? "Sales" : tool === "collections" ? "Collections" : tool ? "Create a collection" : "Artist studio"}>
        {tool === "create" && <p>You’ll need a deployed renderer contract.</p>}
        <WalletButton className="pnd-tool-action" />
      </ToolHeader>
      {!tool && (
        <section className="studio-find pnd-tool-section space-y-5">
          <h2 className="pnd-tool-heading">Look up an artist</h2>
          <DependencyScanForm studio />
        </section>
      )}
      {sales && (
        <div className="pnd-tool-section flex flex-wrap gap-6 underline">
          <Link href="/delist">Find marketplace listings</Link>
          <Link href="/sites">Run your own auction site</Link>
        </div>
      )}
    </ToolPage>
  )
}
