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
          Auctions have no PND fee.
        </p>
        <p className="text-base text-fg-muted leading-relaxed">
          When a collection sells through PND, PND receives part of the
          mint price: up to 10% for collections launched in Studio, 5% for
          Surface V2 sales. PND receives nothing from sales made elsewhere.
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
