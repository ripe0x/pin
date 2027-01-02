"use client"
import { rehearsal } from "@/lib/tbd-time"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePublicClient } from "wagmi"
import { sepolia } from "viem/chains"
import { isAddress, isAddressEqual, type Address } from "viem"
import { useQueries } from "@tanstack/react-query"
import { campaignStatus, readProject, type Project } from "@/lib/tbd-artist"
import { mediaUrl } from "@/lib/tbd-collector"
import { calculate, eth, draftKey, readDraft } from "@/lib/tbd-draft"
import { compact } from "./CampaignPage"
import styles from "./artist.module.css"

export function CampaignIndex({ rows, title = "TBD campaigns", message, artist, demo }: {
  rows: Project[]; title?: string; message?: string; artist: string; demo?:boolean
}) {
  const [draft,restore]=useState("")
  useEffect(()=>{try{restore(readDraft(localStorage.getItem(draftKey(demo?"guest":artist))).fields.title)}catch{}},[artist])
  function priority(p:Project){
    return !isAddressEqual(p.address,artist as Address)||["closed","inactive"].includes(p.sale.phase)?0:p.management.available?1:2
  }
  return <section className={styles.index}>
    <header><h2>{title}</h2><Link href="/tbd/create">Create →</Link></header>
    {draft&&<Link className={styles.row} href="/tbd/create"><span>{draft}</span><span>Local draft</span><span>Resume editing ↗</span></Link>}
    {rows.length > 0 && <div className={styles.labels}><span>Project</span><span>Status</span><span>Early funding</span><span>Available</span></div>}
    {[...rows].sort((l,r)=>priority(l)-priority(r)).map(c => {
      const { unit, total } = calculate(c.fields)
      const pending = !isAddressEqual(c.address, artist as Address)
      const deadline=c.sale.phase==="open"?c.sale.end:c.sale.phase==="streaming"?c.sale.streamEnd:c.sale.phase==="scheduled"?c.sale.start:0
      return <Link className={styles.row} href={`/tbd/${c.project.toLowerCase()}`} key={c.project}>
        <div>{mediaUrl(c.artwork || c.pending,true) && <img src={mediaUrl(c.artwork || c.pending,true)} alt="" referrerPolicy="no-referrer" />}
          <span>{c.fields.title}<small>{c.project.slice(0,6)}…{c.project.slice(-4)}</small></span>
        </div>
        <span>{pending ? "Transfer pending" : campaignStatus(c)}{deadline>0&&<small style={{display:"block"}}>{c.sale.phase==="open"?"Ends ":c.sale.phase==="scheduled"?"Starts ":"Returns until "}{new Date(deadline*1000).toLocaleString()}</small>}</span>
        <span><small>Raised </small>{c.sale.phase === "failed" ? "0 ETH" : eth(unit * c.sale.sold)}{c.sale.phase === "open" && " of " + eth(total)}</span>
        <span><small>Available </small>{compact(c.management.available)} ↗</span>
      </Link>
    })}
    {message && !(draft&&message==="No campaigns indexed yet.") && <p role="status">{message}</p>}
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
    enabled: !!client, retry: 1, refetchInterval: rehearsal ? 8000 : 30000,
  })) })
  const rows = results.flatMap(r => r.data && [r.data.address,r.data.management.pendingArtist].some(a => isAddressEqual(a,artist)) ? [r.data] : [])
  return <CampaignIndex rows={rows} artist={artist} message={!client ? "Campaigns require the Sepolia build."
    : !indexed ? "Campaign index unavailable. You can still open a campaign by its address."
    : results.some(r => r.isLoading) ? "Checking campaigns…"
    : results.some(r => r.isError) ? "Some campaigns couldn’t be loaded."
    : !rows.length ? "No campaigns indexed yet." : undefined} />
}
