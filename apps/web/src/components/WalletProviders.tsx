"use client"

import { RainbowKitProvider, lightTheme } from "@rainbow-me/rainbowkit"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { WagmiProvider, useAccount } from "wagmi"
import { useEffect, useState, type ReactNode } from "react"
import { reconnect } from "@wagmi/core"
import { config } from "@/lib/wagmi"
import { WalletContext, rememberWallet } from "@/components/wallet-context"
import { DevImpersonate } from "@/components/DevImpersonate"
import { repairWalletConnectRpcStorage } from "@/lib/wc-rpc-storage-repair"

import "@rainbow-me/rainbowkit/styles.css"

/**
 * Repairs WalletConnect storage poisoned by an old build's relative "/api/rpc"
 * RPC URL, then triggers wagmi's reconnect — in that order.
 *
 * Ordering is the whole point. WagmiProvider is mounted with
 * `reconnectOnMount={false}` so it does NOT auto-create the WalletConnect
 * provider on load. If it did, that provider would read the still-poisoned
 * rpcMap from IndexedDB and cache a relative URL in memory (racing — and
 * beating — a fire-and-forget repair), which later throws
 * "Provided URL is not compatible with HTTP connection: /api/rpc" the moment
 * the user clicks Rainbow/WalletConnect. Repairing first, then reconnecting,
 * guarantees the provider only ever sees the absolute URL.
 */
function WalletConnectRepairGate() {
  useEffect(() => {
    let cancelled = false
    repairWalletConnectRpcStorage().finally(() => {
      if (!cancelled) void reconnect(config)
    })
    return () => {
      cancelled = true
    }
  }, [])
  return null
}

function WalletAddressBridge({ children }: { children: ReactNode }) {
  const { address, status } = useAccount()
  useEffect(() => {
    if (status === "connected" || status === "disconnected") rememberWallet(address)
  }, [address, status])
  return <WalletContext.Provider value={{ address, loaded: true }}>{children}</WalletContext.Provider>
}

const rkLight = lightTheme({
  accentColor: "#000000",
  accentColorForeground: "#FFFFFF",
  borderRadius: "medium",
  fontStack: "system",
})

/** Everything a wallet needs. Loaded only where Providers.tsx asks for it. */
export default function WalletProviders({ children }: { children: ReactNode }) {
  // Defaults tuned for chain-data reads via wagmi. Out of the box
  // react-query treats every query as immediately stale, so each
  // useReadContract remount or tab-focus event refires its underlying
  // eth_call — meaningful RPC volume on auction pages where 4–5 hooks
  // re-evaluate per route hop. A 30s staleTime + no window-focus
  // refetch covers casual tab toggling without delaying genuinely new
  // state (post-bid revalidation paths use queryClient.invalidateQueries
  // or pass query: { staleTime: 0 } at the call site).
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
          },
        },
      }),
  )

  return (
      <WagmiProvider config={config} reconnectOnMount={false}>
        <QueryClientProvider client={queryClient}>
          <WalletConnectRepairGate />
          <RainbowKitProvider theme={rkLight}>
            <DevImpersonate />
            <WalletAddressBridge>{children}</WalletAddressBridge>
          </RainbowKitProvider>
        </QueryClientProvider>
      </WagmiProvider>
  )
}
