"use client"

import Link from "next/link"
import { useState, type FormEvent } from "react"
import { maxUint256 } from "viem"
import { Icon } from "@/components/artist-page/PageChrome"
import { downloadBlob } from "@/lib/homage/art"
import { eth, publicAddress } from "../draft"

// Match the choices in AuctionTermsForm. A plan never sets listing terms.
const hours = [24, 72, 168]

export function AuctionPlan() {
  const [error, setError] = useState("")
  function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const field = (key: string) => String(data.get(key) ?? "").trim()
    const contract = field("contract")
    const token = field("token")
    const payout = field("payout")
    const duration = Number(field("duration"))
    const reserve = eth(field("reserve"))
    if (contract && !publicAddress(contract)) return setError("Enter a valid Ethereum collection address.")
    if (token && (!/^\d{1,78}$/.test(token) || BigInt(token) > maxUint256)) return setError("Enter a valid whole token ID.")
    if (!!contract !== !!token) return setError("Enter both the collection address and token ID, or leave both blank.")
    if (!reserve) return setError("Enter a reserve of zero or more ETH with up to 18 decimal places.")
    if (!hours.includes(duration)) return setError("Choose 24, 72 or 168 hours.")
    if (payout && !publicAddress(payout)) return setError("Enter a valid public payout address or leave it blank.")
    const draft = {
      status: "Local draft. Ownership and listing eligibility have not been checked.",
      network: "Ethereum", contract: contract || null, token: token || null,
      reserveETH: reserve.canonical, durationHours: duration, proposedPayout: payout || null,
      steps: [
        "Confirm ownership, custody, token quantity, approvals and prior listings.",
        "Check the auction house version and terms in https://pnd.fyi/auction/new.",
        "A different payout address requires a separate V2 transaction before the first bid.",
        "Record the auction house, lot ID and sale URL.",
      ],
    }
    downloadBlob(new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" }), "auction-draft.json")
  }

  return (
    <form className="plan-form" onSubmit={download} onChange={() => setError("")} autoComplete="off">
      <h1>Plan an <em>auction</em></h1>
      <p>Choose the work, reserve and payout address.</p>
      <div className="plan-pair">
        <label>Collection contract<input name="contract" placeholder="0x…" spellCheck={false} /></label>
        <label>Token ID<input name="token" inputMode="numeric" placeholder="Token number" /></label>
        <label>Reserve · ETH<input name="reserve" defaultValue="0.0069" inputMode="decimal" /></label>
        <label>Duration · Hours<select name="duration">{hours.map(n => <option key={n}>{n}</option>)}</select></label>
      </div>
      <label>Proposed payout wallet (optional)<input name="payout" placeholder="Public 0x address" spellCheck={false} /></label>
      {error && <div role="alert">{error}</div>}
      <button className="plan-primary">Save auction draft <Icon name="download" /></button>
      <small>Local draft · No auction created</small>
      <Link className="plan-link" href="/sites">Auction hosting <Icon name="arrow" /></Link>
      <Link className="plan-link" href="/auction/new">Open PND auction setup <Icon name="open" /></Link>
    </form>
  )
}
