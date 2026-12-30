"use client"

import { createContext } from "react"
import Link from "next/link"
import { useSelectedLayoutSegment } from "next/navigation"
import { useAccount } from "wagmi"
import { WalletButton } from "@/components/WalletButton"
import { studioToolHref } from "@/lib/studio-tools"
import { OwnerGate } from "./OwnerGate"
import { useIsStudioOwner } from "./useIsStudioOwner"

export const StudioArtist = createContext<{ address: string; displayName: string } | null>(null)

export function StudioAccess({ address, displayName, children }: {
  address: string
  displayName: string
  children: React.ReactNode
}) {
  // Only the inventory at /studio/[address] is public.
  const tool = useSelectedLayoutSegment()
  if (!tool) return <>{children}</>
  return (
    <OwnerGate address={address} displayName={displayName}>
      <StudioArtist.Provider value={{ address, displayName }}>
        {children}
      </StudioArtist.Provider>
    </OwnerGate>
  )
}

export function ArtistLinks({ address }: { address: string }) {
  const { isConnected } = useAccount()
  const tool = useSelectedLayoutSegment()
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Link prefetch={false} href={`/artist/${address}`}>View public page ↗</Link>
      {!tool && !isConnected && <WalletButton className="pnd-wallet" />}
    </div>
  )
}

export function WorkActions({ address }: { address: string }) {
  const owner = useIsStudioOwner(address)
  return owner ? (
    <>
      <Link prefetch={false} href={studioToolHref(address, "tbd")}>Draft a project</Link>
      <Link prefetch={false} href={studioToolHref(address, "catalog")}>Manage catalog →</Link>
    </>
  ) : null
}
