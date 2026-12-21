import { MAINNET_CHAIN_ID } from "@pin/addresses"
import { surfaceFactory, surfaceFactoryV2 } from "./collection"

export function anySurfaceFactoryLive(chainId: number = MAINNET_CHAIN_ID): boolean {
  return (
    surfaceFactory(chainId) !== null ||
    surfaceFactoryV2(chainId) !== null ||
    process.env.NEXT_PUBLIC_SURFACE_FACTORY !== undefined ||
    process.env.NEXT_PUBLIC_SURFACE_FACTORY_V2 !== undefined
  )
}

export function studioToolHref(address: string, toolId?: string): string {
  if (toolId === "artist-page") return `/studio/page-editor?artist=${address.toLowerCase()}`
  if (toolId === "dependency") return `/dependency/${address.toLowerCase()}`
  if (toolId === "preserve") return `/preserve?address=${address.toLowerCase()}`
  const base = `/studio/${address.toLowerCase()}`
  return toolId ? `${base}/${toolId}` : base
}

export const PUBLIC_ARTIST_LINKS = [
  { href: "/sites", label: "Artist sites" },
  { href: "/docs", label: "Documentation" },
]
