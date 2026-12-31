"use client"
import { useState } from "react"
import { useAccount } from "wagmi"

/**
 * "Refresh my work" icon button. Visible only when the connected wallet
 * address matches the page's artist. Clicking POSTs to
 * `/api/refresh-artist/[address]`, which queues a scan in the worker for new
 * mints on Manifold, SuperRare V2, Transient Labs and Mint.
 *
 * Client-side address match is purely UX — hides the button from
 * collectors and crawlers. The route gates on `isKnownArtist` and the worker
 * ignores a request while one is already running.
 */
type State = "idle" | "loading" | "queued" | "failed"

export function RefreshButton({ artistAddress }: { artistAddress: string }) {
  const { address: connected } = useAccount()
  const [state, setState] = useState<State>("idle")

  if (
    !connected ||
    connected.toLowerCase() !== artistAddress.toLowerCase()
  ) {
    return null
  }

  async function onClick() {
    setState("loading")
    const res = await fetch(`/api/refresh-artist/${artistAddress}`, {
      method: "POST",
    }).catch(() => null)
    setState(res?.ok ? "queued" : "failed")
  }

  const disabled = state === "loading" || state === "queued"
  const tooltip = "Check for new work"

  return (
    <div className="flex flex-col items-end gap-2">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={tooltip}
        title={tooltip}
        className="inline-flex items-center justify-center h-9 w-9 rounded-full border border-gray-200 text-gray-500 hover:border-gray-400 hover:text-fg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <RefreshIcon spinning={state === "loading"} />
      </button>
      <span role="status" className="text-[11px] text-gray-500 text-right max-w-xs">
        {state === "queued" && "Checking for new work. Reload this page in a few minutes."}
        {state === "failed" && "Couldn’t check for new work. Try again."}
      </span>
    </div>
  )
}

function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={spinning ? "animate-spin" : undefined}
      aria-hidden
    >
      <path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
      <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M3 21v-5h5" />
    </svg>
  )
}
