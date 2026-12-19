"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { studioSection } from "@/lib/curated-chrome"
import { studioTools, studioToolHref } from "@/lib/studio-tools"

export function StudioNav({ address }: { address: string }) {
  const pathname = usePathname()
  const overviewHref = studioToolHref(address)

  const current = studioSection(pathname)
  const items = [
    { label: "Overview", href: overviewHref },
    ...studioTools().map((t) => ({
      label: t.label,
      href: studioToolHref(address, t.id),
    })).filter(({ href }) => studioSection(href) === current),
  ]

  function isActive(href: string): boolean {
    if (href === overviewHref) return pathname === overviewHref
    return pathname === href || pathname.startsWith(`${href}/`) ||
      (pathname === studioToolHref(address, "migrate") && href === studioToolHref(address, "listings"))
  }

  return (
    <nav
      aria-label="Studio tools"
      className="flex flex-wrap gap-x-6 gap-y-1 lg:flex-col lg:items-start"
    >
      {items.map((item) => {
        const active = isActive(item.href)
        return (
          <Link
            key={item.href}
            href={item.href}
            prefetch={false}
            aria-current={active ? (pathname === item.href ? "page" : "location") : undefined}
            className="py-2 font-medium text-gray-500 underline-offset-8 [&[aria-current]]:text-fg [&[aria-current]]:underline hover:underline"
          >
            {item.label}
          </Link>
        )
      })}
    </nav>
  )
}
