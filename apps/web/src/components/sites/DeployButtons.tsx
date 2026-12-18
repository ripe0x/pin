"use client"

import Link from "next/link"
import { useAccount } from "wagmi"
import { studioToolHref } from "@/lib/studio-tools"

const TEMPLATE_REPO_URL = "https://github.com/ripe0x/sovereign-artist-site"
const GITHUB_FORK_URL = `${TEMPLATE_REPO_URL}/fork`
const NETLIFY_IMPORT_URL = "https://app.netlify.com/start"
const VERCEL_DEPLOY_URL =
  `https://vercel.com/new/clone?repository-url=${encodeURIComponent(TEMPLATE_REPO_URL)}` +
  `&env=NEXT_PUBLIC_ARTIST_ADDRESS` +
  `&envDescription=${encodeURIComponent("The public Ethereum wallet address that owns your auction house.")}`

export function DeployButtons() {
  const { address: artistAddress } = useAccount()
  return (
    <div className="space-y-4 text-sm leading-relaxed">
      <ol className="list-decimal pl-5 space-y-3 marker:text-current">
        <li>
          If you don’t have an auction house yet,{" "}
          <Link className="underline underline-offset-4" href={artistAddress ? studioToolHref(artistAddress, "auctions") : "/auction/new"}>
            set one up in Studio
          </Link>.
        </li>
        <li>
          <a className="underline underline-offset-4" href={GITHUB_FORK_URL} target="_blank" rel="noopener noreferrer">
            Fork the template on GitHub ↗
          </a>{" "}
          and{" "}
          <a className="underline underline-offset-4" href={NETLIFY_IMPORT_URL} target="_blank" rel="noopener noreferrer">
            import your fork on Netlify ↗
          </a>. You can also{" "}
          <a className="underline underline-offset-4" href={VERCEL_DEPLOY_URL} target="_blank" rel="noopener noreferrer">
            copy the template to Vercel ↗
          </a>.
        </li>
        <li>
          In your host’s environment variables, set <code className="break-all">NEXT_PUBLIC_ARTIST_ADDRESS</code> to
          the public wallet address that owns your auction house.
          {artistAddress && <code className="block break-all mt-1 select-all">{artistAddress}</code>}
        </li>
        <li>Deploy on your host. Open the site and check your auctions before sharing the link.</li>
        <li>
          You can add a custom domain in your hosting settings and set the <code>url</code> record in
          your ENS profile to your site’s address.
        </li>
      </ol>
      <div className="flex gap-x-6 gap-y-2 flex-wrap">
        <a className="underline underline-offset-4" href={TEMPLATE_REPO_URL} target="_blank" rel="noopener noreferrer">
          View the code and setup guide on GitHub ↗
        </a>
      </div>
    </div>
  )
}
