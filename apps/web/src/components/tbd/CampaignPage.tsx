"use client"

import Link from "next/link"
import type { ReactNode } from "react"
import { Icon } from "../artist-page/PageChrome"
import gallery from "../discovery/pages.module.css"
import { calculate, eth, EXIT_GRACE_DAYS, type Fields } from "@/lib/tbd-draft"
import { Amount } from "./Amount"
import { PreviousWork } from "./PreviousWork"
import styles from "./tbd.module.css"

export const days = (value: string) => value + (value === "1" ? " day" : " days")

function Question({ title, children }: { title: string; children: ReactNode }) {
  return <details className={gallery.details}>
    <summary className={gallery.row}>{title}<Icon name="plus" /></summary>
    <div>{children}</div>
  </details>
}

// The editor supplies the same image and description it sends to the renderer.
// Keep all artist controls outside this view.
export function CampaignPage({ fields: d, artist, address, image, description, backing }: {
  fields: Fields
  artist: string
  address?: string
  image: string
  description: string
  backing?: ReactNode
}) {
  const { unit, total, fee, advance, locked, floor } = calculate(d)
  const title = d.title.trim() || "Untitled"
  return <article className={`${gallery.split} ${styles.campaign}`}>
    <div className={`${gallery.showpiece} ${styles.token}`}>
      <figure className={styles.card}>
        <img width={400} height={520} alt={`${title} by ${artist}`} src={image} />
      </figure>
    </div>
    <div className={`${gallery.copy} ${styles.campaignCopy}`}>
      <h1>{title}</h1>
      {address ? <Link prefetch={false} className={gallery.credit} href={`/artist/${address}`}>
        <bdi>{artist}</bdi> <Icon name="arrow" />
      </Link> : <p className={gallery.credit}>{artist}</p>}
      {description && <p className={gallery.about} data-long={description.length > 600 || undefined}>{description}</p>}
      <div className={gallery.fact}>
        <span>Funding goal</span>
        <b><Amount wei={total} /></b>
      </div>
      <p className={styles.threshold}>{d.minimum} {d.minimum === "1" ? "sale" : "sales"} needed in {days(d.duration)}</p>
      {backing ?? <button type="button" className={gallery.prime} aria-disabled="true">
        <span>Back this work</span><span>{eth(unit)}</span>
      </button>}
      <small>You get a numbered token now. When the artist publishes the work, it appears on your token. Delivery isn’t guaranteed.</small>
      <Question title="Can I get my money back?">
        <p>If the sale falls short, you can return your token for the full {eth(unit)} after settlement.</p>
        <p>After funding, you can burn your token for its unreleased balance. It starts at {eth(locked)} and falls to zero over {days(d.stream)}.</p>
        <p>Exits close when that period ends or {EXIT_GRACE_DAYS} days after the artist marks the work complete, whichever comes first. The artist can mark it complete before publishing.</p>
      </Question>
      <Question title="Where does my money go?">
        <p>Per token, the artist can claim {eth(advance)} when the funded sale settles and up to {eth(locked)} over {days(d.stream)}. PND receives {eth(fee)}.</p>
      </Question>
      <Question title="Supply and later sales">
        <p>{supply(d)} Any later sale must be priced at {eth(floor)} or more.</p>
        {+d.wallet > 0 && <p>Limit of {d.wallet} per wallet across all primary sales.</p>}
        {+d.royalty > 0 && <p>Requested resale royalty of {d.royalty}%.</p>}
      </Question>
    </div>
    {address && <PreviousWork address={address} />}
  </article>
}

export function supply(d: Fields) {
  if (+d.limit > 0) return `Up to ${d.limit} early sales. At most ${+d.limit + Number(d.reserve || 0)} tokens can exist at once.`
  return "There’s no early limit. The supply limit is the number sold early" +
    (+d.reserve > 0 ? " plus " + d.reserve + " for later sales." : ".")
}
