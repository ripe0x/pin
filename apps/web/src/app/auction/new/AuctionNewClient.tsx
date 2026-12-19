"use client"

import { ToolHeader, ToolPage } from "@/components/artist-page/ToolPage"
import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { parseAbi } from "viem"
import { useAccount, useReadContract } from "wagmi"
import { WalletButton } from "@/components/WalletButton"
import { useResolvedArtistHouse } from "@/components/auction/useResolvedArtistHouse"
import { AuctionTermsForm } from "@/components/auction/AuctionTermsForm"
import { TokenPreview } from "@/components/auction/TokenPreview"
import { studioToolHref } from "@/lib/studio-tools"
import type { GalleryItem, GalleryPage } from "@/lib/artist-queries"

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/

const ERC1155_INTERFACE_ID = "0xd9b67a26"
const detectAbi = parseAbi([
  "function supportsInterface(bytes4 interfaceId) view returns (bool)",
  "function balanceOf(address account, uint256 id) view returns (uint256)",
])

export function AuctionNewClient() {
  // Wagmi hooks need WagmiProvider mounted, so gate all wagmi-dependent UI
  // behind a mount flag (mirrors StartAuctionCTA / ArtistHeader pattern).
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!mounted) return <AuctionSetup />

  return <Inner />
}

function AuctionSetup({ children }: { children?: React.ReactNode }) {
  return (
    <ToolPage>
      <ToolHeader title="Start an auction">
        <p>
          List any ERC-721 or ERC-1155 you own through your sovereign auction
          house.
        </p>
      </ToolHeader>
      {children}
    </ToolPage>
  )
}

function Inner() {
  const { address } = useAccount()
  const { houseAddress, version, isLoading: houseLoading } =
    useResolvedArtistHouse(address)

  if (!address) {
    return (
      <AuctionSetup>
        <div className="pnd-tool-section space-y-4">
          <p className="text-sm text-gray-500">
            Connect your wallet to list a token.
          </p>
          <WalletButton fullWidth className="pnd-tool-action w-full" />
        </div>
      </AuctionSetup>
    )
  }

  if (houseLoading) {
    return (
      <AuctionSetup>
        <p className="text-sm text-gray-400">Checking your auction house…</p>
      </AuctionSetup>
    )
  }

  if (!houseAddress) {
    return (
      <AuctionSetup>
        <div className="pnd-tool-section space-y-4">
          <h2 className="pnd-tool-heading">
            Deploy your auction house first
          </h2>
          <p className="text-sm text-gray-500">
            You need a sovereign auction house contract before you can list a
            token. It&apos;s a one-time deploy.
          </p>
          <Link
            prefetch={false}
            href={studioToolHref(address, "auctions")}
            className="pnd-tool-action w-full"
          >
            Go to your auction house →
          </Link>
        </div>
      </AuctionSetup>
    )
  }

  return (
    <AuctionSetup>
      <ListForm
        connected={address as `0x${string}`}
        houseAddress={houseAddress}
        houseVersion={version ?? 1}
      />
    </AuctionSetup>
  )
}

function ListForm({
  connected,
  houseAddress,
  houseVersion,
}: {
  connected: `0x${string}`
  houseAddress: `0x${string}`
  houseVersion: 1 | 2
}) {
  const router = useRouter()
  const [contractInput, setContractInput] = useState("")
  const [tokenIdInput, setTokenIdInput] = useState("")
  const [owned, setOwned] = useState(false)
  const previewRef = useRef<HTMLDivElement | null>(null)

  const contractValid = ADDRESS_RE.test(contractInput.trim())
  const tokenIdValid = /^[0-9]+$/.test(tokenIdInput.trim())
  const ready = contractValid && tokenIdValid

  // Standard detection. A contract that answers supportsInterface(0xd9b67a26)
  // with true is ERC1155; everything else goes down the ERC721 path (where
  // TokenPreview's ownerOf check still gates listing).
  const { data: is1155Data, isLoading: standardLoading } = useReadContract({
    address: contractValid ? (contractInput.trim() as `0x${string}`) : undefined,
    abi: detectAbi,
    functionName: "supportsInterface",
    args: [ERC1155_INTERFACE_ID],
    query: { enabled: contractValid },
  })
  const is1155 = is1155Data === true
  const { data: balance1155 } = useReadContract({
    address: contractValid ? (contractInput.trim() as `0x${string}`) : undefined,
    abi: detectAbi,
    functionName: "balanceOf",
    args: tokenIdValid ? [connected, BigInt(tokenIdInput.trim())] : undefined,
    query: { enabled: ready && is1155 },
  })

  // Stable callback so TokenPreview's effect dep is honest.
  const handleOwnedChange = useCallback((next: boolean) => {
    setOwned(next)
  }, [])

  function handlePick(item: GalleryItem) {
    setContractInput(item.contract)
    setTokenIdInput(item.tokenId)
    // Defer scroll so the preview mounts first.
    setTimeout(() => {
      previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
    }, 50)
  }

  function handleCreated() {
    // Land the user on the token detail page so they see the live auction.
    router.push(`/${contractInput.trim()}/${tokenIdInput.trim()}`)
  }

  return (
    <div className="space-y-10">
      <section className="space-y-4">
        <div>
          <h2 className="pnd-tool-heading">
            List any token you own
          </h2>
          <p className="text-sm text-gray-500 mt-1">
            Paste the NFT contract address and token ID. Works for any ERC-721
            or ERC-1155 on Ethereum mainnet.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3">
          <label className="block">
            <span className="pnd-tool-label">
              Contract address
            </span>
            <input
              value={contractInput}
              onChange={(e) => setContractInput(e.target.value)}
              placeholder="0x…"
              spellCheck={false}
              className="pnd-tool-field mt-2 w-full"
            />
            {contractInput && !contractValid && (
              <p className="text-xs text-red-500 mt-1">
                Must be a 0x… 40-character address.
              </p>
            )}
          </label>
          <label className="block">
            <span className="pnd-tool-label">
              Token ID
            </span>
            <input
              value={tokenIdInput}
              onChange={(e) => setTokenIdInput(e.target.value)}
              placeholder="0"
              spellCheck={false}
              className="pnd-tool-field mt-2 w-full"
            />
            {tokenIdInput && !tokenIdValid && (
              <p className="text-xs text-red-500 mt-1">
                Must be a positive integer.
              </p>
            )}
          </label>
        </div>

        {ready && !standardLoading && !is1155 && (
          <div ref={previewRef} className="space-y-4">
            <TokenPreview
              key={`${contractInput.trim()}:${tokenIdInput.trim()}`}
              nftContract={contractInput.trim() as `0x${string}`}
              tokenId={tokenIdInput.trim()}
              expectedOwner={connected}
              onOwnedChange={handleOwnedChange}
            />
            {owned && (
              <div className="rounded border border-gray-200 bg-surface p-5">
                <AuctionTermsForm
                  houseAddress={houseAddress}
                  houseVersion={houseVersion}
                  nftContract={contractInput.trim() as `0x${string}`}
                  tokenId={tokenIdInput.trim()}
                  onSuccess={handleCreated}
                />
              </div>
            )}
          </div>
        )}

        {ready && is1155 && (
          <div ref={previewRef} className="space-y-4">
            {balance1155 === undefined ? (
              <p className="text-sm text-gray-400">Checking your balance…</p>
            ) : balance1155 === 0n ? (
              <p className="text-sm text-red-500">
                You hold no editions of this ERC-1155 token.
              </p>
            ) : (
              <div className="rounded border border-gray-200 bg-surface p-5 space-y-4">
                <p className="text-xs text-gray-500">
                  ERC-1155 token. You hold {balance1155.toString()}{" "}
                  {balance1155 === 1n ? "edition" : "editions"}.
                </p>
                <AuctionTermsForm
                  houseAddress={houseAddress}
                  houseVersion={houseVersion}
                  nftContract={contractInput.trim() as `0x${string}`}
                  tokenId={tokenIdInput.trim()}
                  tokenStandard="erc1155"
                  maxQuantity={balance1155}
                  onSuccess={handleCreated}
                />
              </div>
            )}
          </div>
        )}
      </section>

      <Picker connected={connected} onPick={handlePick} />
    </div>
  )
}

function Picker({
  connected,
  onPick,
}: {
  connected: `0x${string}`
  onPick: (item: GalleryItem) => void
}) {
  const [page, setPage] = useState<GalleryPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetch(`/api/artist/${connected}/tokens?page=0&pageSize=24`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<GalleryPage>
      })
      .then((p) => {
        if (!cancelled) setPage(p)
      })
      .catch((e) => {
        if (!cancelled) setError(String(e?.message ?? e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [connected])

  return (
    <section className="space-y-4">
      <div>
        <h2 className="pnd-tool-heading">
          Or pick from your indexed works
        </h2>
        <p className="text-xs text-gray-500 mt-1">
          We only index works on Foundation, Manifold, SuperRare, Sovereign, and
          Transient. To list anything else, paste the contract above.
        </p>
      </div>

      {loading ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : error ? (
        <p className="text-sm text-red-500">Couldn&apos;t load your works.</p>
      ) : !page || page.tokens.length === 0 ? (
        <p className="text-sm text-gray-400">
          No indexed works found for your wallet.
        </p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {page.tokens.map((item) => (
            <button
              key={`${item.contract}:${item.tokenId}`}
              onClick={() => onPick(item)}
              className="text-left group"
            >
              <div className="aspect-square bg-gray-100 rounded overflow-hidden border border-gray-200 group-hover:border-gray-400 transition-colors">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  className="w-full h-full object-cover"
                />
              </div>
              <p className="text-xs mt-1.5 truncate">{item.title}</p>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
