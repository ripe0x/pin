"use client"

import type { ReactNode } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useAccount } from "wagmi"
import { Icon } from "@/components/artist-page/PageChrome"
import {
  DeployButtons,
  GITHUB_FORK_URL,
  NETLIFY_IMPORT_URL,
  TEMPLATE_REPO_URL,
  VERCEL_DEPLOY_URL,
} from "@/components/sites/DeployButtons"

const options = [
  {
    id: "pnd",
    title: "Host on PND",
    summary: "Gallery on PND · Bids on PND",
    heading: "Use PND’s auction pages",
    description: "PND hosts the public artist and auction pages. Share the link to each auction.",
    note: "PND sets the layout. You maintain your auction house.",
    instructions: [
      "Find your public page at https://pnd.fyi/artists and check the wallet address.",
      "Open https://pnd.fyi/studio to manage your auction house and listings.",
      "Open each auction and check the house, lot, token and payout settings before sharing the link.",
    ],
  },
  {
    id: "link",
    title: "Link to PND from my site",
    summary: "Gallery on your site · Bids on PND",
    heading: "Link to PND from your site",
    description: "Add a link from your site to each work’s auction on PND. For a generative series, link to the collection or its player.",
    note: "Upload the gallery HTML to your host.",
    instructions: [
      "Copy the link for each auction from https://pnd.fyi/auctions. Check the auction house, lot and token.",
      "Add the links to your existing site or build a gallery at https://pnd.fyi/studio/page-editor.",
      "Download the gallery HTML and upload it to your host. Keep the editable project file separately.",
      "Test each link and check playback on your own domain.",
    ],
  },
  {
    id: "fork",
    title: "Host my own auction site",
    summary: "Gallery on your site · Bids on your site",
    heading: "Fork the auction site on GitHub",
    description: "Connect the fork to your host. Set your public wallet address and deploy.",
    note: "The template displays your auction history.",
    instructions: [
      "Check that you have a Sovereign auction house in https://pnd.fyi/studio.",
      `Fork the template at ${GITHUB_FORK_URL} and import the fork on your host. For Netlify, open ${NETLIFY_IMPORT_URL}\n   Or copy the template to Vercel at ${VERCEL_DEPLOY_URL}`,
      "In your host’s environment variables, set NEXT_PUBLIC_ARTIST_ADDRESS to the public Ethereum wallet address that owns your auction house. Optional public settings include NEXT_PUBLIC_ARTIST_NAME for your display name and NEXT_PUBLIC_SITE_URL for your site’s HTTPS origin.",
      "Deploy on the host. Check the network, V1 or V2 auction house, lot, token, reserve, bids and settlement page. This guide covers auctions only. Surface V2 collection minting is unverified.",
      "Copy each lot’s full URL from your new site. V1 links use /auction/ID and V2 links use /auction/v2-ID. Use the auction ID from that house. Token IDs are separate.",
      "Add your domain on the host. You can also set the url record on your ENS profile. Test every auction link.",
      "Keep the domain, repository and hosting accounts under your control. Review updates before deploying them. Save the working source and public settings.",
      `Read the setup guide at ${TEMPLATE_REPO_URL}#readme`,
    ],
  },
]

function setupInstructions(option: (typeof options)[number]) {
  return [
    option.title,
    option.summary,
    option.note,
    "",
    ...option.instructions.map((step, i) => `${i + 1}. ${step}`),
    "",
    "Record the network, auction house address, version, auction ID, collection address, token ID and links for each sale. Changing hosts does not change the auction contract. Check settlement, delivery and outstanding proceeds separately.",
    "",
    "Downloading these instructions does not publish a site or change a listing.",
    "https://pnd.fyi/sites",
  ].join("\n")
}

export function HostingOptions({ children, sampleArtist }: { children: ReactNode; sampleArtist: string }) {
  const searchParams = useSearchParams()
  const option = options.find(({ id }) => id === searchParams.get("host")) ?? options[0]
  const { address } = useAccount()

  function selectHost(id: string) {
    const url = new URL(window.location.href)
    if (id === "pnd") url.searchParams.delete("host")
    else url.searchParams.set("host", id)
    window.history.replaceState(null, "", url)
  }

  return (
    <section className="hosting-options">
      <div>
        <h1>Choose where to host <em>your auctions</em></h1>
        <p>Host the auction page on PND or on your own site. Both use your auction contract.</p>
        <fieldset>
          <legend className="sr-only">Auction hosting options</legend>
          {options.map(({ id, title, summary }) => (
            <label key={id}>
              <input
                type="radio"
                name="host"
                value={id}
                checked={option.id === id}
                onChange={() => selectHost(id)}
              />
              <span>{title}<small>{summary}</small></span>
            </label>
          ))}
        </fieldset>
        <a
          className="hosting-download"
          download="hosting-plan.txt"
          href={`data:text/plain;charset=utf-8,${encodeURIComponent(setupInstructions(option))}`}
        >
          Download setup instructions
          <Icon name="download" />
        </a>
      </div>

      <div className="hosting-result">
        {children}
        <div>
          <div aria-live="polite" aria-atomic="true">
            <h2>{option.heading}</h2>
            <p>{option.description}</p>
          </div>
          <div className="hosting-actions">
            {option.id === "pnd" && (
              <>
                <Link href="/studio">Open Studio on PND <Icon name="open" /></Link>
                <Link href={`/artist/${address?.toLowerCase() ?? sampleArtist}`} prefetch={false}>
                  View artist page <Icon name="arrow" />
                </Link>
              </>
            )}
            {option.id === "link" && (
              <>
                <Link href="/studio/page-editor">Edit my gallery <Icon name="arrow" /></Link>
                <Link href="/auctions">View auctions <Icon name="arrow" /></Link>
              </>
            )}
            {option.id === "fork" && (
              <>
                <a href={GITHUB_FORK_URL} target="_blank" rel="noopener noreferrer">
                  Fork on GitHub <Icon name="open" />
                </a>
                <a href={`${TEMPLATE_REPO_URL}#readme`} target="_blank" rel="noopener noreferrer">
                  Setup guide <Icon name="open" />
                </a>
              </>
            )}
          </div>
          <small>{option.note}</small>
          {option.id === "fork" && (
            <details>
              <summary>Deployment steps</summary>
              <DeployButtons artistAddress={address} />
              <p>Use this setup for auctions. The optional collection card hasn’t been verified for Surface V2 mints.</p>
            </details>
          )}
        </div>
      </div>
    </section>
  )
}
