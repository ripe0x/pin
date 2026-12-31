"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { HowItWorks } from "./HowItWorks"
import { TbdPoster } from "./TbdPoster"
import { calculate, emptyIdea, ideaKey, type IdeaField, landingIdea } from "@/lib/tbd-draft"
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

export function TbdLanding({ children, editions }: { children: ReactNode; editions: ReactNode }) {
  const router = useRouter()
  const [idea, setIdea] = useState(emptyIdea)
  const [index, setIndex] = useState(0)
  const current = useRef(0)
  const [focused, setFocused] = useState(false)
  const [error, setError] = useState("")
  const paused = focused || Boolean(idea.work || idea.purpose)
  const { total, errors } = calculate(idea)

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
    const values = landingIdea(idea)
    if (values) {
      if (errors.minimum || errors.price) {
        document.getElementById(errors.minimum ? "idea-minimum" : "idea-price")?.focus()
        setError(errors.minimum || errors.price || "")
        return
      }
      try {
        sessionStorage.setItem(ideaKey("landing"), JSON.stringify(values))
      } catch {
        document.getElementById("project")?.scrollIntoView()
        setError("Allow browser storage to carry your idea into the campaign.")
        return
      }
    }
    router.push("/tbd/create")
  }

  function input(field: IdeaField, label: string, placeholder = "") {
    const numeric = field === "minimum" || field === "price"
    return <input id={"idea-" + field} aria-label={label} value={idea[field]} autoComplete="off"
      placeholder={idea.work || idea.purpose ? "" : placeholder}
      inputMode={numeric ? field === "price" ? "decimal" : "numeric" : "text"}
      maxLength={numeric ? field === "price" ? 26 : 7 : 180}
      style={numeric ? { width: Math.max(2, idea[field].length + .7) + "ch" } : undefined}
      onKeyDown={numeric ? event => numberKeys(event, idea, field, value => setIdea({ ...idea, [field]: value })) : undefined}
      onChange={event => setIdea({ ...idea, [field]: event.target.value })} />
  }

  return <div className={styles.landing}>
    <TbdPoster>{children}</TbdPoster>
    <form id="project" tabIndex={-1} aria-label="Start a project" onSubmit={event => { event.preventDefault(); start() }}
      onChange={() => setError("")} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
      <div className={styles.sentence}>
        <span>If {input("minimum", "Minimum early sales")} {idea.minimum === "1" ? "copy" : "copies"} of</span>
        <label>{input("work", "What I’d make", hints[index][0])}</label>
        <span>{idea.minimum==="1"?"was":"were"} collected in advance, I could</span>
        <label>{input("purpose", "What the money would let me do", hints[index][1])}</label>
      </div>
      <div className={styles.bottom}>
        <div>{idea.minimum || "…"} {idea.minimum === "1" ? "copy" : "copies"} × {input("price", "Price per token in ETH")} ETH = <Amount wei={total} /></div>
        <button className={styles.primary}>Create <span aria-hidden>→</span></button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
    <HowItWorks estimate={idea}>{editions}</HowItWorks>
  </div>
}
