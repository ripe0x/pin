"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useAccount } from "wagmi"
import { WalletButton } from "@/components/WalletButton"
import { studioToolHref } from "@/lib/studio-tools"
import { calculate, emptyDraft, ideaKey, ideaFields } from "@/lib/tbd-draft"
import { numberKeys } from "./numberKeys"
import { Amount } from "./Amount"
import styles from "./tbd.module.css"

const hints = [
  ["my next photograph", "spend a week in Iceland taking it"],
  ["a portrait of my dad", "pay him to take a week off and sit for it"],
  ["a digital sunset", "make it last a million Ethereum blocks"],
  ["my next GIF", "spend 48 days drawing two seconds"],
  ["a digital clock", "draw all 1,440 minutes by hand"],
]

export function TbdLanding() {
  const router = useRouter()
  const { address, isConnected } = useAccount()
  const [idea, setIdea] = useState(emptyDraft)
  const [index, setIndex] = useState(0)
  const current = useRef(0)
  const [focused, setFocused] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState("")
  const paused = focused || Boolean(idea.work || idea.purpose)
  const { total } = calculate(idea)

  useEffect(() => {
    if (paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    let remaining = hints.map((_, i) => i).filter(i => i !== current.current)
    const timer = window.setInterval(() => {
      if (document.hidden) return
      if (!remaining.length) remaining = hints.map((_, i) => i).filter(i => i !== current.current)
      current.current = remaining.splice(Math.floor(Math.random() * remaining.length), 1)[0]
      setIndex(current.current)
    }, 10000)
    return () => window.clearInterval(timer)
  }, [paused])

  function start() {
    if (!isConnected || !address) { setConnecting(true); return }
    const edited = ideaFields.some(key => idea[key] !== emptyDraft[key])
    if (edited) {
      try {
        const values = Object.fromEntries(ideaFields.filter(k => idea[k] !== emptyDraft[k]).map(k => [k, idea[k].trim()]))
        sessionStorage.setItem(ideaKey(address), JSON.stringify(values))
      } catch {
        setError("Allow browser storage to carry your idea into Studio.")
        return
      }
    }
    router.push(studioToolHref(address, "tbd"))
  }

  function input(field: typeof ideaFields[number], label: string, placeholder = "") {
    const numeric = field === "minimum" || field === "price"
    return <input aria-label={label} value={idea[field]} autoComplete="off"
      placeholder={idea.work || idea.purpose ? "" : placeholder}
      inputMode={numeric ? field === "price" ? "decimal" : "numeric" : "text"}
      maxLength={numeric ? field === "price" ? 26 : 7 : 180}
      style={numeric ? { width: Math.max(2, idea[field].length + .7) + "ch" } : undefined}
      onKeyDown={numeric ? event => numberKeys(event, idea, field, value => setIdea({ ...idea, [field]: value })) : undefined}
      onChange={event => setIdea({ ...idea, [field]: event.target.value })} />
  }

  return <div className={styles.landing}>
    <div className={styles.toolbar}>
      <span>TBD</span>
      <details><summary>How it works</summary>
        <p>Sell a numbered token before making the work. If enough sell, you can claim an advance and receive the rest over time. When you publish, the work appears on those tokens.</p>
        <p>If sales fall short, holders can claim a full refund. Once funded, they can give up their token for its unreleased share while exits are open. Delivery depends on the artist.</p>
      </details>
    </div>
    <form onSubmit={event => { event.preventDefault(); start() }}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
      <div>
        <h1>What would<span> you make</span><br />if you could <em>sell it first?</em></h1>
        <div className={styles.sentence}>
          <span>If {input("minimum", "Minimum early sales")} {idea.minimum === "1" ? "person" : "people"} collected</span>
          <label>{input("work", "What I’d make", hints[index][0])}<small>what I’d make</small></label>
          <span>in advance, I could</span>
          <label>{input("purpose", "What the money would let me do", hints[index][1])}<small>what the money would let me do</small></label>
        </div>
      </div>
      <div className={styles.bottom}>
        <div>{idea.minimum || "…"} {idea.minimum === "1" ? "collector" : "collectors"} × {input("price", "Price per token in ETH")} ETH = <Amount wei={total} /></div>
        {connecting && !isConnected ? <WalletButton className={styles.primary} /> :
          <button className={styles.primary}>Draft my project →</button>}
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  </div>
}
