"use client"

/**
 * One collection's sale settings: read the canonical minter's current config
 * (via the cached /sale API, no client chain read) and edit it through the
 * minter's owner-only setters — price, mint window, max mints, payout,
 * referral share. Each field is its own wallet tx (useWriteContract +
 * receipt) written straight to the minter; owner/admin authority is enforced
 * onchain (onlyCollectionOwnerOrAdmin), so a non-owner's tx reverts. Every
 * confirmed tx refetches the cached state.
 */

import { useCallback, useEffect, useState } from "react"
import { formatEther, parseEther, isAddress, type Address } from "viem"
import { useReadContract, useWaitForTransactionReceipt, useWriteContract } from "wagmi"
import { fixedPriceMinterAbi } from "@pin/abi"
import { PREFERRED_CHAIN, formatWriteError } from "@/components/tx/tx-ui"
import { BTN_SECONDARY, ERROR, HELP, INPUT, LABEL } from "@/components/studio/create/wizard-ui"
import { fetchSaleState, type SaleState } from "./sale-api"

/** unix seconds -> "YYYY-MM-DDTHH:mm" in local time for a datetime-local input. */
function toLocalInput(unix: bigint): string {
  if (unix === 0n) return ""
  const d = new Date(Number(unix) * 1000)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
function fromLocalInput(s: string): bigint {
  if (!s.trim()) return 0n
  const ms = new Date(s).getTime()
  return Number.isNaN(ms) ? 0n : BigInt(Math.floor(ms / 1000))
}

function useSetter(minter: Address | null, onConfirmed: () => void) {
  const write = useWriteContract()
  const receipt = useWaitForTransactionReceipt({ hash: write.data })
  useEffect(() => {
    if (receipt.isSuccess) onConfirmed()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receipt.isSuccess])
  const busy = write.isPending || receipt.isLoading
  const label = write.isPending ? "Confirm in wallet…" : receipt.isLoading ? "Saving…" : "Save"
  const run = (functionName: string, args: readonly unknown[]) => {
    if (!minter) return
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    write.writeContract({ address: minter, abi: fixedPriceMinterAbi, functionName: functionName as any, args: args as any })
  }
  return { run, busy, label, error: write.error }
}

function Field({
  title,
  help,
  children,
}: {
  title: string
  help: string
  children: React.ReactNode
}) {
  return (
    <div className="rounded border border-gray-200 p-3 space-y-2">
      <div className="space-y-0.5">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-gray-500 leading-relaxed">{help}</p>
      </div>
      {children}
    </div>
  )
}

export function SaleSettingsPanel({ collection }: { collection: `0x${string}` }) {
  const [state, setState] = useState<SaleState | "primitiveV2" | null | undefined>(undefined)
  const refetch = useCallback(() => {
    setState(undefined)
    void fetchSaleState(collection).then(setState)
  }, [collection])
  useEffect(() => {
    refetch()
  }, [refetch])

  const loading = state === undefined
  const minter = state === "primitiveV2" ? null : state?.minter ?? null
  const sale = state === "primitiveV2" ? null : state?.sale ?? null

  // Local form fields, seeded from current state.
  const [price, setPrice] = useState("")
  const [start, setStart] = useState("")
  const [end, setEnd] = useState("")
  const [maxMints, setMaxMints] = useState("")
  const [payout, setPayout] = useState("")
  const [referral, setReferral] = useState("")

  useEffect(() => {
    if (!sale) return
    setPrice(formatEther(BigInt(sale.price)))
    setStart(toLocalInput(BigInt(sale.mintStart)))
    setEnd(toLocalInput(BigInt(sale.mintEnd)))
    setPayout(sale.payout)
    setReferral(String(sale.referralShareBps / 100))
  }, [sale])

  // Mints through this sale contract, which is what its limit counts. The
  // collection's own total also includes mints made elsewhere.
  const { data: mintedHere, refetch: refetchMinted } = useReadContract({
    address: minter ?? undefined,
    abi: fixedPriceMinterAbi,
    functionName: "totalMinted",
    chainId: PREFERRED_CHAIN.id,
    query: { enabled: !!minter },
  })
  const saleLimit = sale?.maxMints
  useEffect(() => {
    if (saleLimit === undefined || mintedHere === undefined) return
    const left = BigInt(saleLimit) - mintedHere
    setMaxMints(saleLimit === "0" || left <= 0n ? "" : left.toString())
  }, [saleLimit, mintedHere])

  const priceSetter = useSetter(minter, refetch)
  const windowSetter = useSetter(minter, refetch)
  const maxSetter = useSetter(minter, () => {
    refetch()
    void refetchMinted()
  })
  const payoutSetter = useSetter(minter, refetch)
  const referralSetter = useSetter(minter, refetch)

  if (loading) {
    return <p className="text-[11px] font-mono text-gray-400">Reading current sale settings…</p>
  }
  if (state === "primitiveV2") return <p className={ERROR}>PND can’t edit sale settings for this collection yet.</p>
  if (!minter) {
    return (
      <p className={ERROR}>
        This collection uses its own sale contract. Change its settings there.
      </p>
    )
  }

  const priceValid = price.trim() !== "" && !Number.isNaN(Number(price)) && Number(price) >= 0
  const startU = fromLocalInput(start)
  const endU = fromLocalInput(end)
  const windowValid = endU === 0n || startU === 0n || endU > startU
  // The contract stores a lifetime total, where 0 means no limit.
  const more = /^\d+$/.test(maxMints.trim()) ? BigInt(maxMints.trim()) : null
  const maxTotal =
    maxMints.trim() === "" ? 0n : more && mintedHere !== undefined ? mintedHere + more : null
  const maxValid = maxTotal !== null
  const payoutValid = payout.trim() === "" || isAddress(payout.trim())
  const referralValid =
    /^\d+(\.\d{1,2})?$/.test(referral.trim()) && Number(referral) <= 10

  return (
    <div className="space-y-4">
      <p className="text-xs text-gray-500 leading-relaxed">
        Each change is a separate transaction.
      </p>

      <Field title="Price" help="0 means collectors pay gas only.">
        <div className="flex items-stretch gap-2">
          <input
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            inputMode="decimal"
            placeholder="0.01"
            className={`${INPUT} w-40`}
          />
          <span className="flex items-center text-[11px] font-mono uppercase tracking-wider text-gray-400">ETH</span>
          <button
            type="button"
            disabled={!priceValid || priceSetter.busy}
            onClick={() => priceSetter.run("setPrice", [parseEther(price.trim())])}
            className={BTN_SECONDARY}
          >
            {priceSetter.label}
          </button>
        </div>
        {!priceValid && price.trim() !== "" && <p className={ERROR}>Enter an ETH amount, 0 or more.</p>}
        {priceSetter.error && <p className={ERROR}>{formatWriteError(priceSetter.error, "Set price")}</p>}
      </Field>

      <Field
        title="Mint window"
        help="Leave a field empty for no start or no end."
      >
        <div className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className={LABEL}>Start</span>
            <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} className={INPUT} />
          </label>
          <label className="block">
            <span className={LABEL}>End</span>
            <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} className={INPUT} />
          </label>
          <button
            type="button"
            disabled={!windowValid || windowSetter.busy}
            onClick={() => windowSetter.run("setMintWindow", [startU, endU])}
            className={BTN_SECONDARY}
          >
            {windowSetter.label}
          </button>
        </div>
        {!windowValid && <p className={ERROR}>End must be after start.</p>}
        {windowSetter.error && <p className={ERROR}>{formatWriteError(windowSetter.error, "Set window")}</p>}
      </Field>

      <Field
        title="How many more can be minted?"
        help="Leave empty for no limit."
      >
        <div className="flex items-stretch gap-2">
          <input
            value={maxMints}
            onChange={(e) => setMaxMints(e.target.value)}
            inputMode="numeric"
            placeholder="no limit"
            className={`${INPUT} w-40`}
          />
          <button
            type="button"
            disabled={!maxValid || maxSetter.busy}
            onClick={() => maxTotal !== null && maxSetter.run("setMaxMints", [maxTotal])}
            className={BTN_SECONDARY}
          >
            {maxSetter.label}
          </button>
        </div>
        {maxMints.trim() !== "" && !maxValid && mintedHere !== undefined && (
          <p className={ERROR}>Enter a whole number, 1 or more. To stop minting now, set an end time above.</p>
        )}
        {mintedHere !== undefined && (
          <p className={HELP}>
            {mintedHere.toString()} minted so far.
            {more && maxTotal ? ` Minting stops at ${maxTotal}.` : ""}
            {saleLimit !== "0" && saleLimit !== undefined && BigInt(saleLimit) <= mintedHere
              ? " The current limit has been reached."
              : ""}
          </p>
        )}
        {maxSetter.error && <p className={ERROR}>{formatWriteError(maxSetter.error, "Set max mints")}</p>}
      </Field>

      <Field title="Payout address" help="Mint proceeds go here.">
        <div className="flex items-stretch gap-2">
          <input
            value={payout}
            onChange={(e) => setPayout(e.target.value)}
            spellCheck={false}
            placeholder="0x…"
            className={`${INPUT} flex-1`}
          />
          <button
            type="button"
            disabled={!payoutValid || payout.trim() === "" || payoutSetter.busy}
            onClick={() => payoutSetter.run("setPayoutRecipient", [payout.trim() as Address])}
            className={BTN_SECONDARY}
          >
            {payoutSetter.label}
          </button>
        </div>
        {!payoutValid && <p className={ERROR}>Not a valid address.</p>}
        {payoutSetter.error && <p className={ERROR}>{formatWriteError(payoutSetter.error, "Set payout")}</p>}
      </Field>

      <Field
        title="Referral share"
        help="Paid to the site that refers a mint, including PND. Up to 10%."
      >
        <div className="flex items-stretch gap-2">
          <input
            value={referral}
            onChange={(e) => setReferral(e.target.value)}
            inputMode="numeric"
            placeholder="0"
            className={`${INPUT} w-40`}
          />
          <span className="flex items-center text-[11px] font-mono uppercase tracking-wider text-gray-400">%</span>
          <button
            type="button"
            disabled={!referralValid || referralSetter.busy}
            onClick={() => referralSetter.run("setReferralShareBps", [Math.round(Number(referral) * 100)])}
            className={BTN_SECONDARY}
          >
            {referralSetter.label}
          </button>
        </div>
        {!referralValid && <p className={ERROR}>Enter a percentage from 0 to 10.</p>}
        {referralSetter.error && <p className={ERROR}>{formatWriteError(referralSetter.error, "Set referral share")}</p>}
      </Field>

      <p className="text-[11px] font-mono text-gray-400 leading-relaxed border-t border-gray-100 pt-4">
        Allowlist and limit per wallet are under Mint access.
      </p>
    </div>
  )
}
