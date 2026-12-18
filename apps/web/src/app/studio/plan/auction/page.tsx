import { Artwork } from "@/components/discovery/Artwork"
import { editorialWorks } from "@/lib/discovery-editorial"
import { AuctionPlan } from "./AuctionPlan"
import "../plan.css"

export const metadata = { title: "Plan an auction" }

export default function PlanAuctionPage() {
  const example = editorialWorks().find(work => work.title === "Departure")
  return (
    <section className="plan">
      <figure className="plan-art">
        {example && (
          <>
            <div className="plan-example"><Artwork work={example} /></div>
            <figcaption>{example.title} · {example.artist?.name} · Example image</figcaption>
          </>
        )}
      </figure>
      <AuctionPlan />
    </section>
  )
}
