import { Suspense } from "react"
import { SupportersList } from "@/components/SupportersList"
import Link from "next/link"
import { ToolHeader, ToolPage } from "@/components/artist-page/ToolPage"
export default function AboutPage() {
  return (
    <ToolPage as="article">
      <ToolHeader title="What PND is">
        <p>
          PND gives artists on Ethereum their own tools to preserve, sell and
          publish their work, on contracts they own.
        </p>
        <p>
          It started when Foundation announced it was closing. The work and the
          contracts were still there, but the site artists used to manage them
          was going away. Platforms still matter. The parts underneath should
          keep working when one closes.
        </p>
      </ToolHeader>

      <section className="pnd-tool-section space-y-4">
        <h2 className="pnd-tool-heading">
          Fees
        </h2>
        <p className="text-base text-fg-muted leading-relaxed">
          PND&apos;s contracts take no protocol fee, and auctions have no
          PND fee at all.
        </p>
        <p className="text-base text-fg-muted leading-relaxed">
          On Surface V2 fixed-price sales, the referrer receives 5% of the
          mint price. If there’s no referrer, the full price goes to the
          artist’s payout address. Earlier Surface sales can have different
          referral rates.
        </p>
      </section>

      <section className="pnd-tool-section space-y-4">
        <h2 className="pnd-tool-heading">
          Who makes it
        </h2>
        <p className="text-base text-fg-muted leading-relaxed">
          PND is open source. It was created by{" "}
          <a
            href="https://x.com/ripe0x"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-fg transition-colors"
          >
            ripe
          </a>
          , an artist and developer working onchain.
        </p>
      </section>
      <Suspense fallback={null}>
        <SupportersList />
      </Suspense>
      <Link className="pnd-tool-link block" prefetch={false} href="/log">Build log →</Link>
    </ToolPage>
  )
}
