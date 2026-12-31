import { NextResponse } from "next/server"
import { isAddress } from "viem"
import {
  getCollection,
  getCollectionCover,
  getContractMetadata,
  getRendererPreview,
  getRendererTokenPreview,
} from "@/lib/collection-onchain"
import { decodeInlineMedia } from "@/lib/inline-media"
import {
  getTokenImagesFromMetadata,
  isCollectionInIndexer,
} from "@/lib/indexer-queries"

export const runtime = "nodejs"

// Same ceiling as /api/collections/[address]/preview: every distinct seed
// index is a fresh eth_call, so the space must be bounded.
const MAX_SEED_INDEX = 500

const CACHE_CONTROL =
  "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800"

function unavailable() {
  return new NextResponse(null, { status: 503, headers: { "Cache-Control": "no-store" } })
}

function notFound() {
  return new NextResponse(null, {
    status: 404,
    headers: { "Cache-Control": "public, max-age=60, s-maxage=300" },
  })
}

/** A read that could not be answered is not a missing image: never cache it. */
export async function GET(
  request: Request,
  context: { params: Promise<{ source: string[] }> },
) {
  try {
    return await respond(request, context)
  } catch {
    return unavailable()
  }
}

async function respond(
  _request: Request,
  { params }: { params: Promise<{ source: string[] }> },
) {
  const { source } = await params
  const [kind, address, tokenId, ...extra] = source
  if (extra.length > 0 || !address || !isAddress(address)) return notFound()

  let uri: string | null = null
  if (kind === "token" && tokenId && /^\d+$/.test(tokenId)) {
    const images = await getTokenImagesFromMetadata([
      { contract: address, tokenId },
    ])
    if (!images) return unavailable()
    uri = images.get(`${address.toLowerCase()}:${tokenId}`) ?? null
  } else if (kind === "collection" && tokenId === undefined) {
    // Prevent arbitrary addresses from turning this image route into an
    // RPC amplifier. Only the fixed indexer's Surface set can reach coverOf.
    const indexed = await isCollectionInIndexer(address)
    if (indexed === null) return unavailable()
    if (!indexed) return notFound()
    uri = (await getCollectionCover(address)) || null
    if (!uri) {
      const collection = await getCollection(address)
      uri = (collection && (await getContractMetadata(address, collection.renderer)).image) || null
    }
  } else if (
    (kind === "renderer" || kind === "preview") &&
    tokenId &&
    /^\d+$/.test(tokenId)
  ) {
    const indexed = await isCollectionInIndexer(address)
    if (indexed === null) return unavailable()
    if (!indexed) return notFound()
    const collection = await getCollection(address)
    if (!collection) return notFound()
    if (kind === "renderer") {
      const rendered = await getRendererTokenPreview(
        address,
        collection.renderer,
        BigInt(tokenId),
      )
      uri = rendered?.image ?? null
    } else {
      if (Number(tokenId) > MAX_SEED_INDEX) return notFound()
      const preview = await getRendererPreview(
        address,
        collection.renderer,
        collection.minted + 1n,
        Number(tokenId),
      )
      uri = preview?.image ?? null
    }
  } else {
    return notFound()
  }

  const media = uri ? decodeInlineMedia(uri) : null
  if (!media) return notFound()

  const body = media.body.buffer.slice(
    media.body.byteOffset,
    media.body.byteOffset + media.body.byteLength,
  ) as ArrayBuffer
  return new NextResponse(body, {
    headers: {
      "Cache-Control": CACHE_CONTROL,
      "Content-Type": media.contentType,
      "Content-Length": String(media.body.byteLength),
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
