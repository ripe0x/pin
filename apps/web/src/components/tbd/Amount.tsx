"use client"

import { useQuery } from "@tanstack/react-query"
import { formatEther } from "viem"
import { eth } from "@/lib/tbd-draft"

export function Amount({ wei }: { wei: bigint }) {
  const { data: rate } = useQuery({
    queryKey: ["tbd", "eth-usd"],
    staleTime: 300_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await fetch("https://api.coinbase.com/v2/exchange-rates?currency=ETH", {
        signal, referrerPolicy: "no-referrer", credentials: "omit",
      })
      if (!response.ok) return null
      const usd = Number((await response.json()).data?.rates?.USD)
      return Number.isFinite(usd) && usd > 0 ? usd : null
    },
  })
  const dollars = (rate ?? 0) * Number(formatEther(wei))
  return <span aria-live="polite">
    <strong>{wei ? eth(wei) : "… ETH"}</strong>
    {dollars > 0 && <small title="Approximate value at the Coinbase ETH rate"> {dollars < .01 ? "<$0.01" :
      dollars.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: dollars < 1 ? 2 : 0 })}
    </small>}
  </span>
}
