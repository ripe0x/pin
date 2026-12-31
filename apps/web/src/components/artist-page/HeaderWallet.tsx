"use client"

import Link from "next/link"
import { useChainModal, useConnectModal } from "@rainbow-me/rainbowkit"
import { useAccount, useDisconnect } from "wagmi"
import { useEffect, useRef } from "react"
import { studioToolHref } from "@/lib/studio-tools"

export default function HeaderWallet({ requested = false }: { requested?: boolean }) {
  const { address, isConnected, isReconnecting, chain } = useAccount()
  const { openConnectModal } = useConnectModal()
  const { openChainModal } = useChainModal()
  const { disconnect } = useDisconnect()
  const menu = useRef<HTMLDetailsElement>(null)
  const pending = useRef(requested)

  useEffect(() => {
    if (!pending.current || isReconnecting) return
    if (isConnected) pending.current = false
    else if (openConnectModal) {
      pending.current = false
      openConnectModal()
    }
  }, [isConnected, isReconnecting, openConnectModal])

  useEffect(() => {
    const dismiss = (event: Event) => {
      if (menu.current && !menu.current.contains(event.target as Node)) menu.current.open = false
    }
    document.addEventListener("pointerdown", dismiss)
    document.addEventListener("focusin", dismiss)
    return () => {
      document.removeEventListener("pointerdown", dismiss)
      document.removeEventListener("focusin", dismiss)
    }
  }, [])

  if (!address || !isConnected) return (
    <button type="button" className="pnd-wallet" disabled={!openConnectModal || isReconnecting}
      onClick={openConnectModal}>Connect wallet</button>
  )
  return <details key={address} ref={menu} className="pnd-account" onKeyDown={event => {
    if (event.key === "Escape" && event.currentTarget.open) {
      event.currentTarget.open = false
      event.currentTarget.querySelector("summary")?.focus()
    }
  }}>
    <summary className="pnd-wallet" aria-label={`Account ${address}`}>
      {address.slice(0, 6)}…{address.slice(-4)}
    </summary>
    <div onClick={() => { if (menu.current) menu.current.open = false }}>
      <Link prefetch={false} href={studioToolHref(address)}>Artist studio</Link>
      <Link href="/tbd/collected">Collected</Link>
      <Link prefetch={false} href={`/artist/${address.toLowerCase()}`}>Profile</Link>
      {openChainModal && <button type="button" onClick={openChainModal}>
        Switch network {chain && <span>{chain.name}</span>}
      </button>}
      <button type="button" onClick={() => disconnect()}>Disconnect</button>
    </div>
  </details>
}
