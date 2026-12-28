import { pageMetadata } from "@/lib/page-metadata"
import { AuctionNewClient } from "./AuctionNewClient"

export const metadata = pageMetadata({
  title: "Start an auction",
  description: "List any ERC-721 or ERC-1155 you own through an auction house contract that you own.",
  path: "/auction/new",
})

export default function AuctionNewPage() {
  return <AuctionNewClient />
}
