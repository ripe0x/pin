"use client"

/**
 * Step 1: the artist's already-deployed renderer contract. Calls it for a
 * sample before the artist can continue, since the next chance to notice a
 * wrong address is after paying to deploy.
 *
 * The check is debounced off the typed address and cached per (chainId,
 * address) for the component's lifetime, so pasting the same address twice,
 * or backspacing and retyping, doesn't refire the calls.
 */

import { useEffect, useRef, useState } from "react"
import { type Address } from "viem"
import { usePublicClient, useChainId } from "wagmi"
import { rendererAddressSyntax } from "@/lib/create-collection"
import { checkRenderer, type RendererCheck } from "@/lib/renderer-check"
import type { WizardState } from "./types"
import { LABEL, INPUT, HELP, ERROR, BTN } from "./wizard-ui"

const DEBOUNCE_MS = 400

type CheckState = RendererCheck | { status: "idle" | "checking" | "unreachable" }

export function RendererStep({
  state,
  set,
  onNext,
}: {
  state: WizardState
  set: <K extends keyof WizardState>(key: K, value: WizardState[K]) => void
  onNext: () => void
}) {
  const publicClient = usePublicClient()
  const chainId = useChainId()
  const [check, setCheck] = useState<CheckState>({ status: "idle" })
  const cache = useRef(new Map<string, CheckState>())

  const trimmed = state.rendererAddress.trim()
  const syntax = rendererAddressSyntax(trimmed)

  useEffect(() => {
    if (syntax !== "valid" || !publicClient) {
      setCheck({ status: "idle" })
      return
    }
    const key = `${chainId}:${trimmed.toLowerCase()}`
    const cached = cache.current.get(key)
    if (cached) {
      setCheck(cached)
      return
    }

    let cancelled = false
    setCheck({ status: "checking" })
    const timer = setTimeout(() => {
      void (async () => {
        let result: CheckState
        try {
          result = await checkRenderer(
            {
              getCode: (address) => publicClient.getCode({ address }),
              getStorage: (address, slot) => publicClient.getStorageAt({ address, slot }),
              // Generative renderers can cost over 100M gas per call.
              call: async (to, data) =>
                (await publicClient.call({ to, data, gas: 300_000_000n })).data,
            },
            trimmed as Address,
          )
        } catch {
          result = { status: "unreachable" }
        }
        if (!cancelled) {
          if (result.status !== "unreachable") cache.current.set(key, result)
          setCheck(result)
        }
      })()
    }, DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [trimmed, syntax, chainId, publicClient])

  const canProceed = syntax === "valid" && (check.status === "preview" || check.status === "no-preview")

  return (
    <div className="space-y-5">
      <header className="space-y-1.5">
        <h3 className="text-sm font-medium">Renderer</h3>
        <p className="text-xs text-gray-500 leading-relaxed">
          The contract you deployed that draws the artwork.
        </p>
      </header>

      <div>
        <label className={LABEL} htmlFor="cc-renderer">
          Renderer contract address
        </label>
        <input
          id="cc-renderer"
          className={INPUT}
          value={state.rendererAddress}
          onChange={(e) => set("rendererAddress", e.target.value.trim())}
          placeholder="0x…"
        />
        {syntax === "invalid" && <p className={ERROR}>Invalid address.</p>}
        {check.status === "checking" && <p className={HELP}>Checking renderer…</p>}
        {check.status === "no-contract" && <p className={ERROR}>No contract found at this address.</p>}
        {check.status === "not-renderer" && (
          <p className={ERROR}>This contract doesn&rsquo;t return artwork.</p>
        )}
        {check.status === "unreachable" && (
          <p className={ERROR}>Could not read this address. Check your network and try again.</p>
        )}
        {check.status === "no-preview" && (
          <p className={HELP}>
            This renderer can&rsquo;t be previewed before you deploy. Set a start time
            in the Sale step to check the artwork before minting opens.
          </p>
        )}
      </div>

      {check.status === "preview" && (
        <figure className="space-y-1.5">
          <div className="aspect-square w-full max-w-xs overflow-hidden border border-gray-200">
            {check.preview.kind === "html" ? (
              <iframe
                title="Sample artwork"
                srcDoc={check.preview.html}
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                className="h-full w-full"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={check.preview.src} alt="Sample artwork" className="h-full w-full object-contain" />
            )}
          </div>
          <figcaption className={HELP}>Sample artwork</figcaption>
        </figure>
      )}

      <button onClick={onNext} disabled={!canProceed} className={BTN}>
        Continue
      </button>
    </div>
  )
}
