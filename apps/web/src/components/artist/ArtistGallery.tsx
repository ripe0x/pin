"use client"

import { useThumbnailDemand } from "@/lib/use-thumbnail-demand"
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import Link from "next/link"
import { useInfiniteQuery } from "@tanstack/react-query"
import { formatEther } from "viem"
import type { GalleryItem, GalleryPage } from "@/lib/artist-queries"
import type { SovereignAuctionLite } from "@/lib/auctions"
import { useThumbnailMedia } from "@/lib/use-thumbnail-media"
import { PlatformChip } from "@/components/PlatformChip"
import { TokenCard } from "@/components/TokenCard"
import { MuriTileBadge } from "@/components/token/MuriBadge"

export function ArtistGallery({
  artistAddress,
  initialPage,
}: {
  artistAddress: string
  initialPage: GalleryPage
}) {
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery<GalleryPage>({
    queryKey: ["artist-tokens", artistAddress.toLowerCase()],
    queryFn: async ({ pageParam = 0 }) => {
      const res = await fetch(
        `/api/artist/${artistAddress}/tokens?page=${pageParam}&pageSize=${initialPage.pageSize}`,
      )
      if (!res.ok) throw new Error("Failed to load tokens")
      return res.json()
    },
    initialPageParam: 0,
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
    initialData: { pages: [initialPage], pageParams: [0] },
    // Keep the SSR-hydrated first page warm; refetches happen on tab focus
    // for non-initial pages but not for the seeded one.
    staleTime: 60_000,
  })

  // Defensive dedup by `${contract}:${tokenId}`: guards against a paged
  // response somehow returning a token already shown on a prior page (e.g.
  // a CDN cache-key bug serving the same page twice). Order comes from the
  // server: works on auction first, then newest mint first.
  const items = useMemo<GalleryItem[]>(() => {
    const seen = new Set<string>()
    return (data?.pages ?? [])
      .flatMap((p) => p.tokens)
      .filter((item) => {
        const key = `${item.contract.toLowerCase()}:${item.tokenId}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
  }, [data])

  // Item i always lives in column i % n, so loading another page only adds
  // cards to the bottom of each column and never moves one already shown.
  const columnCount = useSyncExternalStore(subscribeWide, isWide, () => false) ? 4 : 2
  const columns = useMemo(() => {
    const out: GalleryItem[][] = Array.from({ length: columnCount }, () => [])
    items.forEach((item, i) => out[i % columnCount].push(item))
    return out
  }, [items, columnCount])

  // Infinite-scroll sentinel: trigger fetchNextPage when the bottom marker
  // enters the viewport (with a 600px margin so the next page starts loading
  // before the user actually hits the end).
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const node = sentinelRef.current
    if (!node || !hasNextPage) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !isFetchingNextPage) {
          fetchNextPage()
        }
      },
      { rootMargin: "600px 0px" },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  if (initialPage.total === 0) {
    return (
      <div className="space-y-6">
        <div className="text-center py-16 text-gray-400">
          <p className="text-lg">No works found</p>
          <p className="text-sm mt-1">
            PND hasn’t indexed work for this address yet.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 sm:gap-6">
        {columns.map((column, c) => (
          <div key={c} className="flex min-w-0 flex-1 flex-col gap-3 sm:gap-6">
            {column.map((item) => (
              <GalleryCard key={`${item.contract}:${item.tokenId}`} item={item} />
            ))}
          </div>
        ))}
      </div>
      {hasNextPage && (
        <div
          ref={sentinelRef}
          className="py-12 text-center text-sm text-gray-400"
        >
          {isFetchingNextPage ? "Loading more…" : ""}
        </div>
      )}
    </div>
  )
}

// Tailwind's lg breakpoint, matching the old lg:columns-4.
const WIDE = "(min-width: 1024px)"
function subscribeWide(onChange: () => void) {
  const query = window.matchMedia(WIDE)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}
function isWide() {
  return window.matchMedia(WIDE).matches
}

function GalleryCard({ item }: { item: GalleryItem }) {
  const href = item.surface ? `/collections/${item.contract}/${item.tokenId}` : `/${item.contract}/${item.tokenId}`
  const [ratio, setRatio] = useState<number | null>(null)
  const { kind, imgSrc, imgRef, onImgError, videoSrc, onVideoError } =
    useThumbnailMedia(item.imageUrl, 800)

  const thumbnailRef = useThumbnailDemand(item.thumbnailKey)
  const isActive = item.auction?.bucket === "active"

  return (
    <TokenCard
      href={href}
      title={item.title}
      isActive={isActive}
      meta={
        item.auction ? (
          <AuctionCaption auction={item.auction} />
        ) : undefined
      }
    >
      <div
        ref={thumbnailRef}
        className="relative overflow-hidden bg-gray-100"
        style={{ aspectRatio: ratio ?? 1 }}
      >
        <PlatformChip platform={item.platform} />
        {item.muriUriCount != null && (
          <div className="absolute right-1.5 top-1.5 z-10">
            <MuriTileBadge uriCount={item.muriUriCount} />
          </div>
        )}
        {kind === "failed" ? (
          <span className="absolute inset-0 flex items-center justify-center p-2 text-center text-xs text-gray-600">
            Preview unavailable
          </span>
        ) : kind === "video" ? (
          <video
            src={videoSrc}
            className="block w-full h-auto"
            muted
            playsInline
            preload="metadata"
            onError={onVideoError}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget
              if (v.videoWidth && v.videoHeight) {
                setRatio(v.videoWidth / v.videoHeight)
              }
            }}
          />
        ) : (
          <img
            ref={imgRef}
            src={imgSrc}
            alt=""
            className="block w-full h-auto"
            // No loading="lazy": WebKit (iOS Safari) never loaded lazy images
            // in this gallery's old CSS multi-column layout. ponytail: the
            // columns are flex now, so lazy loading could come back once
            // checked on iOS Safari.
            decoding="async"
            onError={onImgError}
            onLoad={(e) => {
              const img = e.currentTarget
              if (img.naturalWidth && img.naturalHeight) {
                setRatio(img.naturalWidth / img.naturalHeight)
              }
            }}
          />
        )}
      </div>
    </TokenCard>
  )
}

// Auction status as a label/value row, borrowing the auction panel's
// settlement/bid-history treatment: muted label on the left, fg value
// (tabular-nums) on the right, with a live/upcoming dot and countdown
// rendered as a subtle timestamp beside the label.
function AuctionCaption({ auction }: { auction: SovereignAuctionLite }) {
  if (auction.bucket === "listed") {
    return (
      <div className="flex items-baseline justify-between gap-2 text-[11px] font-mono">
        <span className="text-fg-muted">Reserve</span>
        <span className="tabular-nums text-fg shrink-0">
          {formatEth(auction.reservePrice)} ETH
        </span>
      </div>
    )
  }
  const isLive = auction.bucket === "active"
  return (
    <div className="flex items-baseline justify-between gap-2 text-[11px] font-mono">
      <span className="inline-flex items-baseline gap-1.5 min-w-0 text-fg-muted">
        <span
          className={`self-center h-1.5 w-1.5 shrink-0 rounded-full ${
            isLive ? "bg-status-live animate-pulse" : "bg-status-upcoming"
          }`}
          aria-hidden
        />
        <span>Top bid</span>
        <span className="text-fg-subtle shrink-0 truncate">
          {isLive ? <LiveCountdown endTimeSec={Number(auction.endTime)} /> : "ending"}
        </span>
      </span>
      <span className="tabular-nums text-fg shrink-0">
        {formatEth(auction.amount)} ETH
      </span>
    </div>
  )
}

function LiveCountdown({ endTimeSec }: { endTimeSec: number }) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000)
    return () => clearInterval(id)
  }, [])
  const remaining = Math.max(0, endTimeSec - now)
  if (remaining === 0) return <>ending</>
  const d = Math.floor(remaining / 86400)
  const h = Math.floor((remaining % 86400) / 3600)
  const m = Math.floor((remaining % 3600) / 60)
  const s = remaining % 60
  if (d > 0) return <>{`${d}d ${h}h`}</>
  if (h > 0) return <>{`${h}h ${m}m`}</>
  if (m > 0) return <>{`${m}m ${s}s`}</>
  return <>{`${s}s`}</>
}

function formatEth(wei: string, decimals = 4): string {
  try {
    const f = formatEther(BigInt(wei))
    const [whole, frac = ""] = f.split(".")
    if (frac.length === 0) return whole
    const trimmed = frac.slice(0, decimals).replace(/0+$/, "")
    return trimmed ? `${whole}.${trimmed}` : whole
  } catch {
    return "0"
  }
}

