"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useIpfsGatewayFallback } from "./use-ipfs-fallback"
import { optimizeImageUrl } from "./optimize-image-url"

/**
 * Below this requested width the image is one of many in a grid, strip or
 * list, so the proxy is the only attempt: if weserv refuses (e.g. a
 * >71-megapixel arweave source), do NOT fall back to the raw URL. That
 * would download a full original, often 10 MB or more, for one tile. The
 * caller shows a placeholder until the worker stores a derivative.
 *
 * At or above this width the image is the page's main work, so a heavy
 * original beats no picture.
 */
const MAIN_WORK_WIDTH = 1000

/**
 * How long a resized tile may load once it is on screen before the next
 * source gets a turn. A cold resize of a large original takes about 8 s.
 */
const TILE_TIMEOUT_MS = 15_000

/**
 * Image source hook for grid tiles. Layers fallbacks differently
 * depending on whether the caller wants a thumbnail or a full tile.
 *
 * **Main work** (width ≥ 1000):
 *  1. weserv-optimized WebP — small, ~95% lighter than raw.
 *  2. If weserv errors, try the raw gateway URL.
 *  3. If raw errors and it's an IPFS URL, rotate gateway.
 *  4. Otherwise `failed` flips true → caller renders a placeholder.
 *
 * **Tile** (width < 1000):
 *  1. weserv-optimized WebP.
 *  2. If weserv errors or stalls on an IPFS or Arweave URL, skip raw, rotate gateway,
 *     try weserv on the new gateway.
 *  3. Otherwise `failed` flips true, never the raw URL. PND's own inline
 *     images are the exception: they are small enough to serve as is.
 *
 * Non-proxyable URLs (`data:`, on-chain SVG, video, unknown hosts) flow
 * through unchanged — `optimizeImageUrl` returns them as-is.
 *
 * Returns a `ref` to attach to the `<img>`. This is necessary because
 * an IMG rendered in server-side HTML may have already fired its native
 * error event before React hydrates — the React onError handler would
 * attach too late and miss it. On mount we inspect `complete +
 * naturalWidth` and synthesize the fallback if the IMG is broken.
 */
export function useOptimizedImage(initialUrl: string, width = 800) {
  const { src: rawSrc, onError: onRawError } =
    useIpfsGatewayFallback(initialUrl)
  const [useProxy, setUseProxy] = useState(true)
  const [failed, setFailed] = useState(false)
  const lastRawRef = useRef<string>(rawSrc)
  const imgRef = useRef<HTMLImageElement | null>(null)

  // When the underlying gateway rotates (rawSrc changes), give the new
  // URL a fresh shot at the proxy and clear the failed state.
  useEffect(() => {
    if (lastRawRef.current !== rawSrc) {
      lastRawRef.current = rawSrc
      setUseProxy(true)
      setFailed(false)
    }
  }, [rawSrc])

  const optimized = optimizeImageUrl(rawSrc, width)
  const proxyApplied = useProxy && optimized !== rawSrc
  const displaySrc = useProxy ? optimized : rawSrc

  const isThumbnail = width < MAIN_WORK_WIDTH && !rawSrc.startsWith("/")

  const onError = useCallback(() => {
    if (proxyApplied) {
      if (isThumbnail) {
        // Skip raw — see MAIN_WORK_WIDTH. Try the
        // next IPFS gateway via proxy; if no rotation available, give
        // up and let the caller render a placeholder.
        const rotated = onRawError()
        if (!rotated) setFailed(true)
        return
      }
      setUseProxy(false)
      return
    }
    // The raw URL also failed. Ask the gateway-rotation hook
    // to try the next gateway. If it can't rotate, the cascade is
    // exhausted — flip `failed` so the caller renders a placeholder.
    const rotated = onRawError()
    if (!rotated) setFailed(true)
  }, [proxyApplied, onRawError, isThumbnail])

  // Catch SSR-rendered images that already failed before hydration —
  // their native error event has come and gone, so the React handler
  // never fires.
  useEffect(() => {
    const img = imgRef.current
    if (img && img.complete && img.naturalWidth === 0) {
      onError()
    }
  }, [displaySrc, onError])

  // A gateway can hold a request open for minutes without an error event.
  // Start the clock when the tile is visible: lazy images load only then.
  const canStall = proxyApplied && isThumbnail
  useEffect(() => {
    const img = imgRef.current
    if (!canStall || !img || typeof IntersectionObserver === "undefined") return
    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || timer) return
      timer = setTimeout(() => {
        if (!img.complete) onError()
      }, TILE_TIMEOUT_MS)
    })
    observer.observe(img)
    return () => {
      observer.disconnect()
      clearTimeout(timer)
    }
  }, [canStall, displaySrc, onError])

  return { src: displaySrc, onError, ref: imgRef, failed }
}
