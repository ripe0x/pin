"use client"

import { ToolHeader, ToolPage } from "@/components/artist-page/ToolPage"
import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ConnectButton } from "@rainbow-me/rainbowkit"
import { useAccount } from "wagmi"
import { BulkDelistPanel } from "@/components/listings/BulkDelistPanel"
import { SellerListingsView } from "@/components/listings/SellerListingsView"
import { useSellerListings } from "@/lib/useSellerListings"

export function DelistClient({
  initialAddress,
  initialInput,
}: {
  initialAddress: string | null
  initialInput: string
}) {
  const router = useRouter()
  const { address: connectedAddress } = useAccount()
  const [input, setInput] = useState(initialInput)
  const [error, setError] = useState("")

  // Auto-populate the URL with the connected wallet once it connects, but
  // only when no address is in the URL yet — don't clobber a shared
  // `?address=` link if a different wallet happens to be connected.
  useEffect(() => {
    if (!connectedAddress) return
    if (initialAddress) return
    router.replace(`/delist?address=${connectedAddress}`)
  }, [connectedAddress, initialAddress, router])

  function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = input.trim()
    if (!trimmed) {
      setError("Enter an address or ENS name.")
      return
    }
    setError("")
    router.push(`/delist?address=${encodeURIComponent(trimmed)}`)
  }

  // Three render states:
  //   1. No resolved address: hero + form.
  //   2. Address resolved but visitor isn't the owner: read-only preview.
  //   3. Address resolved AND matches connected wallet: full interactive
  //      delist panel (same component used on /artist/[address]).
  if (!initialAddress) {
    return (
      <ToolPage>
        <Hero />
        <AddressInputForm
          input={input}
          setInput={setInput}
          onSubmit={onSubmit}
          error={error}
          invalidEns={initialInput.length > 0 && !initialAddress}
        />
      </ToolPage>
    )
  }

  const isOwner =
    !!connectedAddress &&
    connectedAddress.toLowerCase() === initialAddress.toLowerCase()

  return (
    <ToolPage>
      <Hero />
      <AddressInputForm
        input={input}
        setInput={setInput}
        onSubmit={onSubmit}
        error={error}
        invalidEns={false}
      />

      {isOwner ? (
        <BulkDelistPanel artistAddress={initialAddress} />
      ) : (
        <ReadOnlyPreview
          address={initialAddress}
          connectedAddress={connectedAddress}
        />
      )}
    </ToolPage>
  )
}

function Hero() {
  return (
    <ToolHeader title="Marketplace listings">
      <p>Look up a wallet or ENS name to see its Foundation and SuperRare listings. Connect the listing wallet to cancel any you choose.</p>
      <p>You pay gas. Auctions with bids can’t be canceled.</p>
    </ToolHeader>
  )
}

function AddressInputForm({
  input,
  setInput,
  onSubmit,
  error,
  invalidEns,
}: {
  input: string
  setInput: (v: string) => void
  onSubmit: (e: React.FormEvent) => void
  error: string
  invalidEns: boolean
}) {
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="flex gap-2">
        <input
          aria-label="Wallet address or ENS name"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="0x... or name.eth"
          className="pnd-tool-field flex-1"
        />
        <button
          type="submit"
          className="pnd-tool-action"
        >
          Preview
        </button>
      </div>
      {error && <p className="text-sm text-red-500">{error}</p>}
      {invalidEns && (
        <p className="text-sm text-red-500">
          No address found for {input}. Check the spelling or paste a 0x address.
        </p>
      )}
      <div className="flex items-center gap-3 text-sm text-gray-500">
        <span>or</span>
        <ConnectButton.Custom>
          {({ openConnectModal, account, mounted }) => {
            if (!mounted) return null
            if (account) {
              return (
                <span className="text-xs text-gray-400">
                  Connected as {account.displayName}
                </span>
              )
            }
            return (
              <button
                type="button"
                onClick={openConnectModal}
                className="text-sm font-medium underline hover:text-fg transition-colors"
              >
                Connect your wallet
              </button>
            )
          }}
        </ConnectButton.Custom>
      </div>
    </form>
  )
}

function ReadOnlyPreview({
  address,
  connectedAddress,
}: {
  address: string
  connectedAddress: string | undefined
}) {
  const { state, refresh } = useSellerListings(address)

  if (state.kind === "idle" || state.kind === "loading") {
    return (
      <Section>
        <p className="text-sm text-gray-500">Loading listings for {short(address)}…</p>
      </Section>
    )
  }
  if (state.kind === "error") {
    return (
      <Section>
        <p className="text-sm text-red-500">{state.message}</p>
        <button
          onClick={refresh}
          className="mt-3 text-xs font-medium underline text-gray-700 hover:text-fg"
        >
          Try again
        </button>
      </Section>
    )
  }

  const total = state.auctions.length + state.buyNows.length

  // Partial result with no rows: the scan couldn't complete on one or
  // both platforms (upstream RPC failure or per-adapter timeout). We
  // can't honestly say "nothing here" — be explicit and offer a retry.
  if (total === 0 && state.partial) {
    return (
      <Section>
        <header className="flex items-start gap-3">
          <WarnBadge />
          <div>
            <h2 className="text-sm font-semibold text-gray-900">
              Couldn&rsquo;t check right now
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              The marketplace scan for{" "}
              <span className="font-mono">{short(address)}</span> didn&rsquo;t
              complete. This usually means an upstream RPC is rate-limited or
              down for a few minutes.
            </p>
            <button
              onClick={refresh}
              className="mt-3 text-xs font-medium underline text-gray-700 hover:text-fg"
            >
              Try again
            </button>
          </div>
        </header>
      </Section>
    )
  }

  if (total === 0) {
    return (
      <Section>
        <header className="flex items-start gap-3">
          <CheckBadge />
          <div>
            <h2 className="text-sm font-semibold text-gray-900">
              Nothing to cancel
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              {short(address)} has no active listings on Foundation or
              SuperRare right now.
            </p>
            <p className="mt-3 text-xs text-gray-400">
              View this wallet&rsquo;s work on{" "}
              <Link
                href={`/artist/${address}`}
                className="underline hover:text-fg"
              >
                their artist page
              </Link>
              .
            </p>
          </div>
        </header>
      </Section>
    )
  }

  return (
    <Section>
      <header className="mb-4 space-y-1">
        <h2 className="text-sm font-semibold text-gray-900">
          {total} active {total === 1 ? "listing" : "listings"}
        </h2>
        <p className="text-xs text-gray-500">
          {connectedAddress
            ? "This is not the connected wallet. Switch to "
            : "Connect "}
          <span className="font-mono">{short(address)}</span>
          {" "}to choose listings to cancel.
        </p>
      </header>

      {state.partial && (
        <div className="mb-4 border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          One of the marketplace scans didn&rsquo;t complete. The list below
          may be missing rows.{" "}
          <button
            onClick={refresh}
            className="font-medium underline hover:text-amber-700"
          >
            Refresh
          </button>
        </div>
      )}

      <SellerListingsView
        mode="readOnly"
        auctions={state.auctions}
        buyNows={state.buyNows}
        meta={state.meta}
      />
    </Section>
  )
}

function Section({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-surface p-5">
      {children}
    </div>
  )
}

function short(addr: string): string {
  if (addr.length < 12) return addr
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`
}

function CheckBadge() {
  return (
    <span
      aria-hidden="true"
      className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polyline points="20 6 9 17 4 12" />
      </svg>
    </span>
  )
}

function WarnBadge() {
  return (
    <span
      aria-hidden="true"
      className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700"
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <line x1="12" y1="8" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    </span>
  )
}
