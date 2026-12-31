"use client"

import Link from "next/link"
import { useAccount } from "wagmi"
import { WalletButton } from "@/components/WalletButton"
import { useDeployHouse } from "./useDeployHouse"
import { formatWriteError } from "@/components/tx/tx-ui"
import { AddressLink, TxLink } from "./tx"

/**
 * One-time per-artist CTA: deploys the artist's auction house clone via the
 * factory (V2 when its address is live, V1 until then — useDeployHouse owns
 * that pick). Renders nothing if the connected wallet is not the artist or
 * if no factory is deployed yet. After a successful deploy it shows a
 * confirmation card with the new contract address + tx link until the user
 * acknowledges it.
 */
export function DeployHouseCTA({ artistAddress }: { artistAddress: string }) {
  const { address: connected } = useAccount()
  const isArtist =
    !!connected && connected.toLowerCase() === artistAddress.toLowerCase()

  const {
    factoryAddress,
    houseAddress,
    deploy,
    txHash,
    isPending,
    isMining,
    isSuccess,
    error,
  } = useDeployHouse(artistAddress)

  if (!isArtist) return null
  if (!factoryAddress) return null

  // Show success state right after deploy so the user sees what happened.
  // Self-dismisses on the next page load: isSuccess + txHash are reset, and
  // the houseAddress early-out below returns null when the wallet already
  // has a house.
  if (isSuccess && houseAddress && txHash) {
    return (
      <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-5 space-y-3">
        <div>
          <h3 className="text-base font-semibold tracking-tight text-emerald-900">
            Auction house ready
          </h3>
        </div>
        <div className="flex flex-col gap-1">
          <AddressLink address={houseAddress} label="Contract:" />
          <TxLink hash={txHash} label="Deploy tx:" />
        </div>
        <Link
          href="/auction/new"
          className="pnd-tool-action w-full"
        >
          List a work →
        </Link>
      </div>
    )
  }

  // Standard "no house yet" state — already-deployed artists hit this branch's
  // early-out below.
  if (houseAddress) return null

  function handleDeploy() {
    if (!connected) return
    // createAuctionHouse takes no args — the factory uses msg.sender as the
    // artist, so a stranger can't squat someone else's slot.
    deploy()
  }

  if (!connected) {
    return (
      <WalletButton fullWidth className="pnd-tool-action w-full" />
    )
  }

  const busy = isPending || isMining

  return (
    <div className="rounded-lg border border-gray-200 bg-surface p-5 space-y-4">
      <div>
        <h3 className="text-base font-semibold tracking-tight">
          Set up your auction house
        </h3>
        <p className="text-sm text-gray-500 mt-1">
          Your own auction contract. No PND fee. It can’t be upgraded or
          transferred.
        </p>
      </div>
      <button
        onClick={handleDeploy}
        disabled={busy}
        className="pnd-tool-action w-full"
      >
        {isPending
          ? "Confirm in wallet…"
          : isMining
            ? "Deploying…"
            : "Deploy auction house"}
      </button>
      {txHash && isMining && (
        <TxLink hash={txHash} label="Pending tx:" />
      )}
      {error && (
        <p className="text-xs text-red-500 break-words">
          {formatWriteError(error, "Setup")}
        </p>
      )}
    </div>
  )
}
