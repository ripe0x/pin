import { ToolHeader, ToolPage } from "@/components/artist-page/ToolPage"
import { MuriMintFlow } from "@/components/muri/MuriMintFlow"

export default function MuriPage() {
  return (
    <ToolPage>
      <ToolHeader title="Preserve onchain">
        <p>
          Mint a new token on your Manifold contract, with a file hash and
          backup links stored onchain through MURI. Every link leads to the
          same IPFS file, so keep it pinned.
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
