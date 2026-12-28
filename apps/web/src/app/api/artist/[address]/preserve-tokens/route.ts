import { NextRequest, NextResponse } from "next/server"
import { discoverFoundationPinnedTokens } from "@/lib/onchain-discovery"
import { getCachedTokenRefs } from "@/lib/artist-cache"
import { resolveArtistParam } from "@/lib/artist-param"
import { withRouteContext } from "@/lib/rpc-log"

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ address: string }> },
) {
  const { address: raw } = await params
  // Only names and addresses; anything else would be a pointless lookup.
  if (!/^0x[a-fA-F0-9]{40}$/.test(raw) && !raw.includes(".")) {
    return NextResponse.json({ error: "Invalid ENS name or address" }, { status: 400 })
  }

  try {
    const address = await resolveArtistParam(raw)
    if (!address) return NextResponse.json({ error: "Name has no address" }, { status: 404 })
    const tokens = await withRouteContext(
      "/api/artist/[address]/preserve-tokens",
      async () =>
        discoverFoundationPinnedTokens(
          await getCachedTokenRefs(address),
        ),
    )

    return NextResponse.json(
      { address, tokens, count: tokens.length },
      {
        headers: {
          "Cache-Control":
            tokens.length > 0
              ? "public, max-age=86400, stale-while-revalidate=3600"
              : "no-store",
        },
      },
    )
  } catch (err) {
    console.error("Preserve token discovery failed:", err)
    return NextResponse.json(
      { error: "Failed to discover tokens" },
      { status: 500 },
    )
  }
}
