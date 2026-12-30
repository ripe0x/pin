import type { Metadata } from "next"
import Link from "next/link"
import { ToolHeader, ToolPage } from "@/components/artist-page/ToolPage"

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: false },
}

export default function NotFound() {
  return (
    <ToolPage>
      <ToolHeader title="Page not found">
        <p>The link may be mistyped, or this artist or work isn’t on PND.</p>
      </ToolHeader>
      <nav aria-label="Keep browsing" className="flex flex-wrap gap-x-8 gap-y-3">
        {[["Works", "/works"], ["Artists", "/artists"], ["Releases", "/collections"], ["Auctions", "/auctions"], ["Home", "/"]].map(([label, href]) => (
          <Link key={href} href={href} prefetch={false} className="underline underline-offset-4 py-1">{label}</Link>
        ))}
      </nav>
    </ToolPage>
  )
}
