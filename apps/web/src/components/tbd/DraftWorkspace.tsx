"use client"

import { useRef, useState } from "react"
import { useAccount } from "wagmi"
import { useQuery } from "@tanstack/react-query"
import { artistName } from "@/app/tbd/draft/artist"
import type { Draft } from "@/lib/tbd-draft"
import { ProjectEditor } from "./ProjectEditor"

export function DraftWorkspace() {
  const { address, status } = useAccount()
  const [reviewing, setPreview] = useState(false)
  const guest = useRef<Draft | null>(null)
  const { data: name } = useQuery({
    queryKey: ["tbd-artist", address],
    queryFn: () => address ? artistName(address) : null,
    enabled: !!address,
    staleTime: 300_000,
  })
  if (status === "reconnecting") return <p>Opening TBD…</p>
  const owner = address?.toLowerCase() ?? "guest"
  return <ProjectEditor key={owner} reviewing={reviewing} setPreview={setPreview} address={owner} guest={guest}
    displayName={address ? name || `${address.slice(0, 6)}…${address.slice(-4)}` : "Your name"} />
}
