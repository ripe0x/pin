"use client"

import { useEffect, useState } from "react"
import { useAccount } from "wagmi"
import { httpsLink } from "@/lib/artist-page"
import { DeployButtons } from "./DeployButtons"

// A profile link can point anywhere. It doesn't establish that an auction site exists.
export function SitePanel({ artistAddress }: { artistAddress: string }) {
  const { address: connected } = useAccount()
  const isOwner = connected?.toLowerCase() === artistAddress.toLowerCase()
  const [siteUrl, setSiteUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!isOwner) return
    const controller = new AbortController()
    setSiteUrl(null)
    fetch(`/api/artist/${artistAddress}/ens-url`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        if (!controller.signal.aborted && typeof data?.url === "string") {
          setSiteUrl(httpsLink(data.url))
        }
      })
      .catch(() => {
        // The optional ENS lookup must never block setup.
      })
    return () => controller.abort()
  }, [isOwner, artistAddress])

  if (!isOwner) return null

  return (
    <div className="space-y-5">
      {siteUrl && (
        <div className="text-sm">
          <h3 className="font-semibold">Website on your ENS profile</h3>
          <a href={siteUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 break-all">
            {siteUrl} ↗
          </a>
        </div>
      )}
      <div className="rounded-lg border border-gray-200 bg-surface p-5 space-y-4">
        <h3 className="font-semibold">Host your own auction site</h3>
        <DeployButtons artistAddress={artistAddress} />
      </div>
    </div>
  )
}
