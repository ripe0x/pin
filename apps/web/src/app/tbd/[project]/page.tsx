import type { Metadata } from "next"
import { Collector } from "@/components/tbd/Collector"
import { loadCampaign, type Props } from "./campaign"

export const dynamic = "force-dynamic"

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { campaign, artist } = await loadCampaign((await params).project)
  const title = campaign.fields.title + " by " + artist
  const url = "/tbd/" + campaign.project
  const images = [{ url: url + "/share", width: 1200, height: 630, alt: title }]
  const description = campaign.fields.description.slice(0, 180) || "An edition on TBD."
  return { title, description, robots: { index: false }, openGraph: { title, description, url, images },
    twitter: { card: "summary_large_image", title, description, images } }
}

export default async function Page({ params }: Props) {
  const { campaign, artist } = await loadCampaign((await params).project)
  return <Collector initial={campaign} artist={artist} />
}
