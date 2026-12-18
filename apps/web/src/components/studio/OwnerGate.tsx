"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useAccount } from "wagmi"
import { WalletButton } from "@/components/WalletButton"

function shortAddr(addr: string): string {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`
}

/**
 * Wraps the studio content: children render only when the connected
 * wallet matches the studio's address. Disconnected wallets get a
 * connect prompt; mismatched wallets get a quiet refusal with a link
 * to the public profile.
 *
 * Like every owner gate in the app this is presentational only — the
 * data behind the studio is public and contracts check onchain writes.
 * The artist page API separately verifies signed updates. The gate keeps a collector who follows a studio link from
 * seeing a wall of dead controls, nothing more.
 */
export function OwnerGate({
  address,
  displayName,
  children,
}: {
  address: string
  /** Resolved display name for the refusal copy (ENS or truncated 0x). */
  displayName: string
  children: React.ReactNode
}) {
  // Mount gate: the server (and first client render) always shows the
  // connect prompt, so SSR HTML never contains owner-only UI and
  // hydration can't mismatch. Wallet reconnect flips this right after
  // mount.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const { address: connected, isConnected } = useAccount()

  const isOwner =
    mounted &&
    isConnected &&
    !!connected &&
    connected.toLowerCase() === address.toLowerCase()

  if (isOwner) return <>{children}</>

  if (mounted && isConnected && connected) {
    return (
      <div className="max-w-xl space-y-3">
        <p className="pnd-tool-heading">
          This studio belongs to {displayName}.
        </p>
        <p className="text-base text-gray-600">
          You are connected as {shortAddr(connected)}. Switch to{" "}
          {shortAddr(address)} to manage this work.
        </p>
        <Link
          href={`/artist/${address.toLowerCase()}`}
          className="inline-block text-xs font-medium underline text-gray-700 hover:text-fg"
        >
          View the public page instead
        </Link>
      </div>
    )
  }

  return (
    <div className="max-w-xl space-y-4">
      <h2 className="pnd-tool-heading">Open your studio</h2>
      <p className="text-base text-gray-600 leading-relaxed">
        Connect the wallet that owns this studio to manage listings,
        auctions, your catalog, and your site.
      </p>
      <WalletButton className="pnd-tool-action" />
    </div>
  )
}
