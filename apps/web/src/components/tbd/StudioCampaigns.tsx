"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePublicClient } from "wagmi"
import { sepolia } from "viem/chains"
import { isAddress, isAddressEqual, type Address } from "viem"
import { useQueries } from "@tanstack/react-query"
import { campaignStatus, readProject, type Project } from "@/lib/tbd-artist"
import { mediaUrl } from "@/lib/tbd-collector"
import { calculate, eth } from "@/lib/tbd-draft"
import { compact } from "./CampaignPage"
import styles from "./artist.module.css"

export function CampaignIndex({ rows, title = "TBD campaigns", message, artist }: {
  rows: Project[]; title?: string; message?: string; artist: string
}) {
  return <section className={styles.index}>
    <header><h2>{title}</h2><Link href="/tbd/create">Create →</Link></header>
    {rows.length > 0 && <div className={styles.labels}><span>Project</span><span>Status</span><span>Raised</span><span>Available</span></div>}
    {rows.map(c => {
      const { unit, total } = calculate(c.fields)
      const pending = !isAddressEqual(c.address, artist as Address)
      return <Link className={styles.row} href={`/tbd/${c.project.toLowerCase()}`} key={c.project}>
        <div>{mediaUrl(c.artwork || c.pending,true) && <img src={mediaUrl(c.artwork || c.pending,true)} alt="" referrerPolicy="no-referrer" />}
          <span>{c.fields.title}<small>{c.project.slice(0,6)}…{c.project.slice(-4)}</small></span>
        </div>
        <span>{pending ? "Transfer pending" : campaignStatus(c)}</span>
        <span><small>Raised </small>{c.sale.phase === "failed" ? "0 ETH" : eth(unit * c.sale.sold)}{c.sale.phase === "open" && " of " + eth(total)}</span>
        <span><small>Available </small>{compact(c.management.available)} ↗</span>
      </Link>
    })}
    {message && <p role="status">{message}</p>}
  </section>
}

export function StudioCampaigns({ addresses, artist, indexed }: { addresses: Address[]; artist: Address; indexed: boolean }) {
  const client = usePublicClient({ chainId: sepolia.id })
  const [recent, setRecent] = useState<Address>()
  useEffect(() => {
    try {
      const value = localStorage.getItem("tbd:recent:" + artist.toLowerCase())
      setRecent(value && isAddress(value) ? value : undefined)
    } catch {}
  }, [artist])
  const projects = recent && !addresses.some(a => isAddressEqual(a,recent)) ? [recent,...addresses] : addresses
  const results = useQueries({ queries: projects.map(project => ({
    queryKey: ["tbd-managed", project], queryFn: () => readProject(client!, project),
    enabled: !!client, retry: 1, refetchInterval: 30000,
  })) })
  const rows = results.flatMap(r => r.data && [r.data.address,r.data.management.pendingArtist].some(a => isAddressEqual(a,artist)) ? [r.data] : [])
  return <CampaignIndex rows={rows} artist={artist} message={!client ? "Campaigns require the Sepolia build."
    : !indexed ? "Campaign index unavailable. You can still open a campaign by its address."
    : results.some(r => r.isLoading) ? "Checking campaigns…"
    : results.some(r => r.isError) ? "Some campaigns couldn’t be loaded."
    : !rows.length ? "No campaigns indexed yet." : undefined} />
}
