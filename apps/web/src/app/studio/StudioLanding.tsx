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
        <p>
          {sales ? "Connect your wallet to manage auctions and marketplace listings."
            : tool === "collections" ? "Connect your wallet to manage your collections, prices and mint access."
            : tool ? "Connect your wallet to start. You’ll need a deployed renderer contract."
            : "Connect your wallet to manage your work, sales and collections."}
        </p>
        <WalletButton className="pnd-tool-action" />
      </ToolHeader>
      {!tool && (
        <section className="studio-find pnd-tool-section space-y-5">
          <h2 className="pnd-tool-heading">Look up an artist</h2>
          <p>Explore the work and its sources without connecting a wallet.</p>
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
