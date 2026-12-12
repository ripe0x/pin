"use client"

import Link from "next/link"
import { useState } from "react"
import { Icon } from "@/components/artist-page/PageChrome"
import { Artwork } from "@/components/discovery/Artwork"
import { downloadBlob } from "@/lib/homage/art"
import { classifyUrl, extractArweaveId, extractBareCid } from "@/lib/metadata-host"
import styles from "./files.module.css"

type Work = {
  title: string
  image: string
  href: string
  video: boolean
  program: boolean
  hasAuction: boolean
}

function fileInfo(work: Work) {
  const { image } = work
  const cid = extractBareCid(image)
  const ar = extractArweaveId(image)
  const { host } = classifyUrl(image)
  const source = work.video ? "Video" : "Image"
  const program = work.program ? " This work also has an HTML program. Back up the program and its inputs." : ""
  if (cid) return ["IPFS", "Requires a pinned copy", `${source} CID · ${cid}. Check that a provider still pins this file.` + program]
  if (ar) return ["Arweave", "Try another gateway", `${source} ID · ${ar}. You can request the file from an Arweave gateway.` + program]
  if (image.startsWith("data:image/")) return ["Embedded image", "Check the metadata", "The metadata contains the image. Save the metadata with the artwork." + program]
  if (host && host !== "pnd.fyi" && !host.endsWith(".pnd.fyi")) return [host, "Check the file host", `${source} link · ${host}. Download a copy while the file is available.` + program]
  return ["Storage unknown", "Check the original", "Check the original file link in the token metadata." + program]
}

function services(work: Work) {
  const [, contract, token] = work.href.split("/")
  return [
    ["Public page", "Hosted by PND", "Page goes offline", "Download your gallery from the artist page editor and host it on your own site."],
    ["Files", ...fileInfo(work)],
    ["Contract", "Ethereum", "Still on Ethereum", `Contract · ${contract}\nToken ID · ${token}\nYou can read this token with another Ethereum explorer.`],
    ["Auction", work.hasAuction ? "Auction indexed" : "Status unknown", "PND bidding unavailable",
      "PND closing would not cancel an auction. Save the auction contract address and check for another bidding site."],
    ["Audience", "Check permissions", "PND saves unavailable",
      "Saved artists live in each visitor’s browser. Collect email addresses only with permission."],
  ]
}

export function ServicesReport({ address, name, sample, works }: {
  address: string
  name: string
  sample: boolean
  works: Work[]
}) {
  const [active, select] = useState(0)
  const [closed, toggle] = useState(false)
  const work = works[active] ?? works[0]
  const rows = services(work)
  const inventory = "/dependency/" + address
  const label = sample ? name + " · Example" : name

  function download() {
    const report = [
      work.title, label, address, new Date().toISOString(), "https://pnd.fyi" + work.href,
      ...rows.map(([service, today, after, note]) =>
        [service, "Today · " + today, "If PND closes · " + after, note].join("\n")),
      "File locations come from public links. Availability has not been tested.",
      "Full inventory · https://pnd.fyi" + inventory,
    ].join("\n\n")
    downloadBlob(new Blob([report], { type: "text/plain;charset=utf-8" }), "artwork-services.txt")
  }

  return (
    <div className={styles.layout}>
      <div className={styles.gallery}>
        <Link className={styles.main} href={work.href} prefetch={false}>
          <Artwork work={work} priority />
        </Link>
        {works.length > 1 && (
          <div className={styles.rail} role="group" aria-label="Select artwork">
            {works.map((item, i) => (
              <button key={item.href} aria-label={item.title} aria-pressed={i === active} onClick={() => select(i)}>
                <Artwork work={item} />
              </button>
            ))}
          </div>
        )}
      </div>
      <section className={styles.report}>
        <div className={styles.meta}>
          <Link href="/studio"><Icon name="arrow" angle={180} />My work</Link>
          <Link href={"/artist/" + address} prefetch={false}>{label}</Link>
        </div>
        <h1 aria-live="polite">{work.title}</h1>
        <h2>Services this work uses</h2>
        <div className={styles.option}>
          <button role="switch" aria-checked={closed} onClick={() => toggle(!closed)}>
            Show what changes if PND closes <span aria-hidden="true" />
          </button>
          <small>{closed ? "If PND closes" : "Today"}</small>
        </div>
        <div key={work.href}>
          {rows.map(([title, today, after, note]) => (
            <details key={title}>
              <summary>{title}<span>{closed ? after : today}</span></summary>
              <p>{note}</p>
              {title === "Files" && <Link href="/backups">Back up your artwork →</Link>}
              {title === "Contract" && <Link href={work.href} prefetch={false}>View token →</Link>}
            </details>
          ))}
        </div>
        <button className={styles.download} onClick={download}>Download report <Icon name="download" /></button>
        <Link className={styles.more} href={inventory} prefetch={false}>Open full inventory <Icon name="arrow" /></Link>
      </section>
    </div>
  )
}
