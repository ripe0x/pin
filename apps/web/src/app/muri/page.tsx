import { ToolHeader, ToolPage } from "@/components/artist-page/ToolPage"
import { MuriMintFlow } from "@/components/muri/MuriMintFlow"

export default function MuriPage() {
  return (
    <ToolPage>
      <ToolHeader title="Preserve onchain">
        <p>
          Mint a new token through the MURI protocol on your existing Manifold
          contract. Its artwork is pinned to IPFS across several gateways, and a
          SHA-256 integrity hash plus the fallback links are stored onchain, so
          the piece stays verifiable even if one source disappears.
        </p>
        <p className="mt-2 text-xs text-gray-500">
          This mints a new piece. Tokens you&rsquo;ve already minted can&rsquo;t
          be converted to MURI.
        </p>
      </ToolHeader>
      <MuriMintFlow />
    </ToolPage>
  )
}
