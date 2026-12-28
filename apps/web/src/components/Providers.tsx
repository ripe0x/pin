"use client"

import dynamic from "next/dynamic"
import { usePathname } from "next/navigation"
import { useEffect, useState, type ReactNode } from "react"
import { WalletContext, lastWallet, type WalletState } from "@/components/wallet-context"
import { usesWallet } from "@/lib/curated-chrome"

const loadWallet = () => import("@/components/WalletProviders")
const WalletProviders = dynamic(loadWallet)

/**
 * Wallet code is most of the site's JavaScript, so pages for browsing and
 * reading (usesWallet in curated-chrome.ts) leave it out.
 */
export function Providers({ children }: { children: ReactNode }) {
  return usesWallet(usePathname())
    ? <WalletProviders>{children}</WalletProviders>
    : <WithoutWallet>{children}</WithoutWallet>
}

function WithoutWallet({ children }: { children: ReactNode }) {
  const [state, setState] = useState<WalletState>({ loaded: false })
  useEffect(() => {
    setState({ address: lastWallet(), loaded: false })
    // Fetch the wallet code as soon as someone reaches for a link that needs it.
    const warm = (event: Event) => {
      const link = event.target instanceof Element && event.target.closest("a")
      if (link && link.origin === location.origin && usesWallet(link.pathname)) void loadWallet()
    }
    document.addEventListener("pointerover", warm)
    document.addEventListener("focusin", warm)
    return () => {
      document.removeEventListener("pointerover", warm)
      document.removeEventListener("focusin", warm)
    }
  }, [])
  return (
    <WalletContext.Provider value={state}>
      <div data-shell>{children}</div>
    </WalletContext.Provider>
  )
}
