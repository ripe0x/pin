import Link from "next/link"
import { PublicSettings } from "./PublicSettings"

export const TEMPLATE_REPO_URL = "https://github.com/ripe0x/sovereign-artist-site"
export const GITHUB_FORK_URL = `${TEMPLATE_REPO_URL}/fork`
export const NETLIFY_IMPORT_URL = "https://app.netlify.com/start"
export const VERCEL_DEPLOY_URL =
  `https://vercel.com/new/clone?repository-url=${encodeURIComponent(TEMPLATE_REPO_URL)}` +
  `&env=NEXT_PUBLIC_ARTIST_ADDRESS` +
  `&envDescription=${encodeURIComponent("The public Ethereum wallet address that owns your auction house.")}`

export function DeployButtons({ artistAddress }: { artistAddress?: string }) {
  return (
    <div className="space-y-4 text-sm leading-relaxed">
      <ol className="list-decimal pl-5 space-y-3 marker:text-current">
        <li>
          Check that you have an auction house in{" "}
          <Link className="underline underline-offset-4" href={artistAddress ? `/studio/${artistAddress}/auctions` : "/studio"}>
            Studio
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
          View source on GitHub ↗
        </a>
        <a className="underline underline-offset-4" href={`${TEMPLATE_REPO_URL}/archive/refs/heads/main.zip`}>
          Download source ZIP ↓
        </a>
      </div>
      <PublicSettings key={artistAddress} artistAddress={artistAddress} />
    </div>
  )
}
