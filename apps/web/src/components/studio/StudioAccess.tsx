"use client"

import Link from "next/link"
import { useSelectedLayoutSegment } from "next/navigation"
import { useAccount } from "wagmi"
import { WalletButton } from "@/components/WalletButton"
import { studioToolHref } from "@/lib/studio-tools"
import { OwnerGate } from "./OwnerGate"
import { useIsStudioOwner } from "./useIsStudioOwner"

export function StudioAccess({ address, displayName, children }: {
  address: string
  displayName: string
  children: React.ReactNode
}) {
  // Only the inventory at /studio/[address] is public.
  const tool = useSelectedLayoutSegment()
  if (!tool) return <>{children}</>
  return <OwnerGate address={address} displayName={displayName}>{children}</OwnerGate>
}

export function ArtistLinks({ address }: { address: string }) {
  const owner = useIsStudioOwner(address)
  const { isConnected } = useAccount()
  const tool = useSelectedLayoutSegment()
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Link prefetch={false} href={`/artist/${address}`}>View public page ↗</Link>
      {owner ? (
        <Link prefetch={false} href={studioToolHref(address, "artist-page")} className="pnd-wallet">Edit page</Link>
      ) : !tool && !isConnected && <WalletButton className="pnd-wallet" />}
    </div>
  )
}

export function WorkActions({ address }: { address: string }) {
  const owner = useIsStudioOwner(address)
  return owner ? (
    <Link prefetch={false} href={studioToolHref(address, "catalog")}>Manage catalog →</Link>
  ) : null
}
