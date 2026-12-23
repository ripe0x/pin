"use client"

import dynamic from "next/dynamic"
import { usePathname } from "next/navigation"
import { PageHeader } from "@/components/artist-page/PageChrome"
import { chromeForPath } from "@/lib/curated-chrome"

const OverlayNavbar = dynamic(() => import("@/components/OverlayNavbar").then((m) => m.OverlayNavbar))

export function Navbar() {
  return chromeForPath(usePathname()).navbar === "gallery" ? <PageHeader /> : <OverlayNavbar />
}
