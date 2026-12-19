"use client"

import { useCallback, type RefObject } from "react"
import { isCrawlerUserAgent } from "./crawler-agent"
import { thumbnailBatchSize } from "./thumbnail-demand"

// Share one observer and batch across every gallery, including client
// navigation. A failed submission must never interrupt media display.
const watching = new Map<Element, string>()

// A background tab can have intersecting tiles before anyone opens it.
function syncVisibility() {
  if (document.hidden) observer?.disconnect()
  else for (const node of watching.keys()) observer?.observe(node)
}

function stopWatching(node: Element) {
  observer?.unobserve(node)
  watching.delete(node)
  if (!watching.size) document.removeEventListener("visibilitychange", syncVisibility)
}

const waiting = new Set<string>()
const sent = new Set<string>()
let observer: IntersectionObserver | undefined
let timer: ReturnType<typeof setTimeout> | undefined

function schedule() {
  if (!timer && waiting.size) timer = setTimeout(flush, 900)
}

async function flush() {
  const keys = Array.from(waiting).slice(0, thumbnailBatchSize)
  for (const key of keys) {
    waiting.delete(key)
    if (sent.size >= 1024) sent.delete(sent.values().next().value!)
    sent.add(key)
  }
  try {
    const res = await fetch("/api/media/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(keys),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) throw Error("Thumbnail request failed")
  } catch {
    // A later visit can retry. Never loop on a failed request.
    for (const key of keys) sent.delete(key)
  } finally {
    timer = undefined
    schedule()
  }
}

export function useThumbnailDemand(key?: string, imageRef?: RefObject<HTMLImageElement | null>) {
  return useCallback((node: Element | null) => {
    if (imageRef) imageRef.current = node instanceof HTMLImageElement ? node : null
    if (!key || !node || sent.has(key) || !("IntersectionObserver" in window)
      || isCrawlerUserAgent(navigator.userAgent)) return
    observer ??= new IntersectionObserver(entries => {
      for (const { target, isIntersecting, intersectionRatio } of entries) {
        const id = watching.get(target)
        if (document.hidden || !id || !isIntersecting || intersectionRatio <= 0 || !target.getClientRects().length) continue
        stopWatching(target)
        if (!sent.has(id)) waiting.add(id)
      }
      schedule()
    }, { threshold: 0.001 })
    if (!watching.size) document.addEventListener("visibilitychange", syncVisibility)
    watching.set(node, key)
    if (!document.hidden) observer.observe(node)
    return () => {
      if (imageRef) imageRef.current = null
      stopWatching(node)
    }
  }, [key, imageRef])
}
