"use client"

import { useRef, useState } from "react"
import { useAccount, usePublicClient } from "wagmi"
import { mainnet } from "wagmi/chains"
import { CreateLoading } from "./CreateHeading"
import { useQuery } from "@tanstack/react-query"
import { artistName } from "@/app/tbd/create/artist"
import type { Draft } from "@/lib/tbd-draft"
import { ProjectEditor } from "./ProjectEditor"

export function DraftWorkspace() {
  const { address, status } = useAccount()
  const [reviewing, setPreview] = useState(false)
  const guest = useRef<Draft | null>(null)
  const titleSelected = useRef(false)
  const client = usePublicClient({ chainId: mainnet.id })
  const { data: name, isLoading } = useQuery({
    queryKey: ["tbd-artist", address],
    queryFn: async () => {
      if (!address) return null
      const stored = await artistName(address).catch(() => null)
      if (stored || !client) return stored
      // A missing or stale PND record need not suppress a new mainnet primary name.
      return client.getEnsName({ address }).catch(() => null)
    },
    retry: false,
    refetchOnWindowFocus: false,
    enabled: !!address,
    staleTime: 300_000,
  })
  if (status === "reconnecting") return <CreateLoading />
  const owner = address?.toLowerCase() ?? "guest"
  return <ProjectEditor key={owner} titleSelected={titleSelected} resolvingName={isLoading} reviewing={reviewing} setPreview={setPreview} address={owner} guest={guest}
    displayName={address ? name || `${address.slice(0, 6)}…${address.slice(-4)}` : "Your name"} />
}
