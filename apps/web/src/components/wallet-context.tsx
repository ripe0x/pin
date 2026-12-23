"use client"

import { createContext, useContext } from "react"

/**
 * The connected address, readable without loading wallet code.
 *
 * `loaded` is false on pages that never use a wallet. There the address is
 * the last one connected in this browser: enough for a link to Studio, which
 * checks the real connection itself.
 */
export type WalletState = { address?: `0x${string}`; loaded: boolean }

export const WalletContext = createContext<WalletState>({ loaded: false })
export const useWalletState = () => useContext(WalletContext)

const KEY = "pnd:last-wallet"

export function rememberWallet(address?: string) {
  try {
    if (address) localStorage.setItem(KEY, address)
    else localStorage.removeItem(KEY)
  } catch {
    // Storage can be blocked. The link then leads to the general Studio page.
  }
}

export function lastWallet(): `0x${string}` | undefined {
  try {
    const saved = localStorage.getItem(KEY)
    return saved && /^0x[0-9a-fA-F]{40}$/.test(saved) ? (saved as `0x${string}`) : undefined
  } catch {
    return undefined
  }
}
