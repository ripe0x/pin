import { loadCampaign, type Props } from "../campaign"
import { shareImage } from "@/lib/tbd-share"

export const runtime = "nodejs"
export async function GET(_: Request, { params }: Props) {
  const { campaign, artist } = await loadCampaign((await params).project)
  const png = await shareImage(campaign.fields.title, artist, campaign.pending)
  return new Response(new Uint8Array(png), { headers: {
    "Content-Type": "image/png", "Cache-Control": "public, max-age=300, s-maxage=900",
  } })
}
