"use client"

import { PageFooter } from "./artist-page/PageChrome"
import type { ReactNode } from "react"
import { usePathname } from "next/navigation"
import { chromeForPath } from "@/lib/curated-chrome"

/**
 * The shared shell around every page. Curated immersive pages
 * (curated-chrome.ts) drop it and ship their own footer. usePathname() is
 * available during SSR, so the server renders the right one.
 */
export function MainShell({ children }: { children: ReactNode }) {
  const gallery = chromeForPath(usePathname()).navbar === "gallery"
  return <main className={gallery ? "pnd-shell" : undefined}>{children}</main>
}

export function ShellFooter() {
  return chromeForPath(usePathname()).navbar === "gallery" ? <PageFooter /> : null
}
