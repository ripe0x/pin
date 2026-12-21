import type { Metadata } from "next"
import { isAddress } from "viem"
import { notFound } from "next/navigation"
import { CollectionSettingsTool } from "@/components/studio/collections/CollectionSettingsTool"
import { getCollectionsByOwnerFromIndexer } from "@/lib/indexer-queries"

import { anySurfaceFactoryLive, studioToolHref } from "@/lib/studio-tools"

type Params = Promise<{ address: string }>
type SearchParams = Promise<{ collection?: string; section?: string }>

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/

export const metadata: Metadata = {
  title: "Collections",
  robots: { index: false, follow: false },
}

export default async function StudioCollectionsPage({
  params,
  searchParams,
}: {
  params: Params
  searchParams: SearchParams
}) {
  const { address: raw } = await params
  const address = decodeURIComponent(raw).toLowerCase()
  if (!ADDRESS_RE.test(address)) notFound()

  const { collection, section } = await searchParams
  const initialCollection = typeof collection === "string" && isAddress(collection) ? collection : null

  const owned = (await getCollectionsByOwnerFromIndexer(address)) ?? []

  return (
    <div className="space-y-6">
      <CollectionSettingsTool
        key={`${address}-${initialCollection}-${section}`}
        owned={owned}
        initialCollection={initialCollection}
        initialSection={section === "sale" ? "Sale" : section === "mint-gate" ? "Mint access" : "Contract"}
        createHref={anySurfaceFactoryLive() ? studioToolHref(address, "create") : undefined}
      />
    </div>
  )
}
