"use client"

import Link from "next/link"
import type { DiscoveredToken } from "@/lib/onchain-discovery"
import type { PinStatus } from "@/lib/pinning"
import { useThumbnailMedia } from "@/lib/use-thumbnail-media"
import { filesFor } from "./pin-state"

type Props = {
  statuses: Map<string, PinStatus>
  onPin?: (cid: string) => void
}

const labels: Record<PinStatus, string> = {
  queued: "Queued",
  pinned: "Confirmed",
  pinning: "In progress",
  failed: "Failed",
  unknown: "Unconfirmed",
}

export function PreserveGrid({ tokens, ...props }: Props & { tokens: DiscoveredToken[] }) {
  if (!tokens.length) return <p>No indexed Foundation works found for this address.</p>
  return (
    <div className="divide-y divide-gray-200">
      {tokens.map(token => (
        <PreserveCard key={token.contract + ":" + token.tokenId} token={token} {...props} />
      ))}
    </div>
  )
}

function PreserveCard({ token, statuses, onPin }: Props & { token: DiscoveredToken }) {
  const title = token.metadata?.name ?? `#${token.tokenId}`
  const { kind, imgSrc, imgRef, onImgError, videoSrc, onVideoError } =
    useThumbnailMedia(token.mediaHttpUrl ?? "", 300)

  return (
    <div className="flex gap-4 py-5">
      <Link href={`/${token.contract}/${token.tokenId}`} prefetch={false}
        className="shrink-0 w-16 sm:w-24 aspect-square self-start bg-gray-100" aria-label={title}>
        {kind === "failed" || !token.mediaHttpUrl ? null : kind === "video" ? (
          <video src={videoSrc} className="w-full h-full object-contain"
            muted playsInline preload="metadata" onError={onVideoError} />
        ) : (
          <img ref={imgRef} src={imgSrc} alt="" className="w-full h-full object-contain"
            loading="lazy" onError={onImgError} />
        )}
      </Link>
      <div className="flex-1 min-w-0 space-y-2">
        <Link href={`/${token.contract}/${token.tokenId}`} prefetch={false}
          className="font-medium break-words">{title}</Link>
        {filesFor(token).map(({ role, cid }) => {
          const status = cid && statuses.get(cid)
          return (
            <div key={role} className="text-sm">
              <div className="flex flex-wrap gap-x-3">
                <span>{role}</span>
                <span className={status === "failed" ? "text-red-700" : "text-gray-600"}>
                  {!cid ? "No IPFS reference found" : status ? labels[status] : "Unchecked"}
                </span>
                {cid && onPin && (!status || status === "failed" || status === "unknown") && (
                  <button className="underline" onClick={() => onPin(cid)}>
                    {status === "failed" ? "Retry" : "Pin"}
                  </button>
                )}
              </div>
              {cid && <p className="font-mono break-all text-xs text-gray-500">{cid}</p>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
