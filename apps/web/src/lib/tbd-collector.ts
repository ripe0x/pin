import { encodeFunctionData, formatEther, isAddressEqual, parseAbi, type Address, type PublicClient } from "viem"
import { sepolia } from "viem/chains"
import { campaignAbi, campaignMedia, factory, implementation, rendererImplementation } from "./tbd-campaign.ts"
import { tickSeconds, rehearsal } from "./tbd-time.ts"
import { calculate, emptyDraft, eth, FEE_BPS, type Fields } from "./tbd-draft.ts"

export const collectorAbi = parseAbi([
  "function implementationOf(address) view returns (address)",
  "function name() view returns (string)",
  "function artist() view returns (address)",
  "function renderer() view returns (address)",
  "function token() view returns (address)",
  "function description() view returns (string)",
  "function pendingImage() view returns (string)",
  "function image() view returns (string)",
  "function animationUrl() view returns (string)",
  "function state() view returns (uint8)",
  "function windowStart() view returns (uint64)",
  "function windowEnd() view returns (uint64)",
  "function windowLength() view returns (uint64)",
  "function streamStart() view returns (uint64)",
  "function streamEnd() view returns (uint64)",
  "function streamLength() view returns (uint64)",
  "function completedAt() view returns (uint64)",
  "function exitGrace() view returns (uint64)",
  "function advanceBps() view returns (uint16)",
  "function royaltyBps() view returns (uint16)",
  "function feeBps() view returns (uint16)",
  "function earlyPrice() view returns (uint256)",
  "function minPublicPrice() view returns (uint256)",
  "function minCopies() view returns (uint256)",
  "function earlyLimit() view returns (uint256)",
  "function publicAllotment() view returns (uint256)",
  "function maxPerAddress() view returns (uint256)",
  "function cap() view returns (uint256)",
  "function earlyMinted() view returns (uint256)",
  "function publicOpen() view returns (bool)",
  "function publicPrice() view returns (uint256)",
  "function publicCapacity() view returns (uint256)",
  "function openSpots() view returns (uint256)",
  "function firstPublicId() view returns (uint256)",
  "function exitValue() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function mintedBy(address) view returns (uint256)",
  "function ownerOf(uint256) view returns (address)",
  "function valueOf(uint256) view returns (uint256)",
  "function mint(uint256 quantity) payable returns (uint256)",
  "function remint() payable returns (uint256)",
  "function mintPublic(uint256 quantity) payable returns (uint256)",
  "function finalize()",
  "function refund(uint256 tokenId)",
  "function exit(uint256 tokenId) returns (uint256)",
  "event Transfer(address indexed from,address indexed to,uint256 indexed tokenId)",
])

export const phases = ["inactive","scheduled","open","closed","failed","streaming","ended"] as const
export type Sale = {
  grace?: number
  scale?: number
  feeBps?: number
  phase: typeof phases[number]
  sold: bigint
  now: number
  start: number
  end: number
  streamStart: number
  streamEnd: number
  completed: boolean
  publicOpen: boolean
  publicPrice: bigint
  capacity: bigint
  spots: bigint
  firstPublic: bigint
  refund: bigint
  cap: bigint
}
export type Campaign = {
  mount?: {ready:boolean; credit:string}
  mediaUnavailable?: boolean
  project: Address
  address: Address
  fields: Fields
  pending: string
  artwork: string
  animation: string
  sale: Sale
}

export function previewSale(fields: Fields): Sale {
  return { phase: "open", sold: 0n, start: 0, end: Number(fields.duration) * tickSeconds, now: 0,
    streamStart: 0, streamEnd: 0, completed: false, publicOpen: false, publicPrice: 0n, capacity: 0n,
    spots: 0n, firstPublic: 0n, refund: 0n, cap: 0n }
}

export function offer(fields: Fields, sale: Sale) {
  if (sale.feeBps !== undefined && BigInt(sale.feeBps) !== FEE_BPS) return null
  const { unit } = calculate(fields)
  if (sale.phase === "open") return { method: "mint", price: unit, label: "Back this work" } as const
  if (sale.publicOpen && sale.capacity > 0n) return { method: "mintPublic", price: sale.publicPrice, label: "Collect" } as const
  if (sale.spots > 0n && sale.phase === "streaming") return { method: "remint", price: unit, label: "Back this work" } as const
  return null
}

export function availability(d: Fields, sale: Sale) {
  if (sale.publicOpen) return sale.capacity ? sale.capacity + " available" : "Sold out"
  if (sale.phase !== "open") return sale.spots ? sale.spots + " available again" : ""
  const { unit, floor } = calculate(d)
  const limit = Number(d.limit)
  const reserve = Number(d.reserve)
  return [
    limit ? (limit - Number(sale.sold)) + " left in this sale" : "",
    reserve ? reserve + " reserved for later" : !limit ? "This sale sets the edition size" : "",
    floor > unit ? "Later sales start at " + eth(floor) : "",
  ].filter(Boolean).join(" · ")
}

export function mediaUrl(uri: string, image = false) {
  if (uri.startsWith("ipfs://")) return "https://ipfs.io/ipfs/" + uri.slice(7)
  if (uri.startsWith("ar://")) return "https://arweave.net/" + uri.slice(5)
  if (/^https:\/\//i.test(uri) || (image && /^data:image\/(svg\+xml|png|jpeg|gif|webp|avif)[;,]/i.test(uri))) return uri
  return ""
}

// Pin all reads to one block so the price and availability belong to the same sale.
export async function readCampaign(client: PublicClient, project: Address, snapshot?: {number: bigint; timestamp: bigint}): Promise<Campaign> {
  if (await client.getChainId() !== sepolia.id) throw Error("Wrong network")
  const block = snapshot ?? await client.getBlock()
  const base = { abi: collectorAbi, blockNumber: block.number } as const
  const impl = await client.readContract({ ...base, address: factory, functionName: "implementationOf", args: [project] })
  if (!isAddressEqual(impl, implementation)) throw Error("Unknown campaign")
  const token = { abi: collectorAbi, address: project }
  const [name, address, renderer, state, start, end, duration, streamStart, streamEnd, stream, done, grace,
    advance, royalty, fee, price, floor, min, limit, reserved, wallet, cap, sold, publicOpen, publicPrice,
    capacity, spots, firstPublic, refund] = await client.multicall({
    blockNumber: block.number, allowFailure: false,
    contracts: [
      { ...token, functionName: "name" },
      { ...token, functionName: "artist" },
      { ...token, functionName: "renderer" },
      { ...token, functionName: "state" },
      { ...token, functionName: "windowStart" },
      { ...token, functionName: "windowEnd" },
      { ...token, functionName: "windowLength" },
      { ...token, functionName: "streamStart" },
      { ...token, functionName: "streamEnd" },
      { ...token, functionName: "streamLength" },
      { ...token, functionName: "completedAt" },
      { ...token, functionName: "exitGrace" },
      { ...token, functionName: "advanceBps" },
      { ...token, functionName: "royaltyBps" },
      { ...token, functionName: "feeBps" },
      { ...token, functionName: "earlyPrice" },
      { ...token, functionName: "minPublicPrice" },
      { ...token, functionName: "minCopies" },
      { ...token, functionName: "earlyLimit" },
      { ...token, functionName: "publicAllotment" },
      { ...token, functionName: "maxPerAddress" },
      { ...token, functionName: "cap" },
      { ...token, functionName: "earlyMinted" },
      { ...token, functionName: "publicOpen" },
      { ...token, functionName: "publicPrice" },
      { ...token, functionName: "publicCapacity" },
      { ...token, functionName: "openSpots" },
      { ...token, functionName: "firstPublicId" },
      { ...token, functionName: "exitValue" },
    ],
  })
  if (!phases[state]) throw Error("Unknown campaign state")
  const scale = duration%86400n===0n && stream%86400n===0n ? 86400 : duration%60n===0n && stream%60n===0n ? 60 : 1
  // A broken or replacement renderer must never block settlement, withdrawals or returns.
  let description="", pending="", artwork="", animation="", mountSeed="", mediaUnavailable=false
  let mount: Campaign["mount"]
  try {
    const media = { ...base, address: renderer }
    const [source, text, cover, image, movie] = await Promise.all([
      client.readContract({ ...media, functionName: "token" }),
      client.readContract({ ...media, functionName: "description" }),
      client.readContract({ ...media, functionName: "pendingImage" }),
      client.readContract({ ...media, functionName: "image" }),
      client.readContract({ ...media, functionName: "animationUrl" }),
    ])
    if (!isAddressEqual(source, project)) throw Error("Renderer mismatch")
    description=text; pending=cover; artwork=image; animation=movie
    if (rehearsal && !cover) {
      const clone = await client.getCode({address:renderer,blockNumber:block.number})
      if(clone?.toLowerCase()!=="0x363d3d373d3d3d363d73"+rendererImplementation.slice(2)+"5af43d82803e903d91602b57fd5bf3") throw Error("Custom renderer")
      const cfg = {...media,abi:campaignAbi}
      const [ready,credit,seed] = await Promise.all([
        client.readContract({...cfg,functionName:"configured"}),
        client.readContract({...cfg,functionName:"credit"}),
        client.readContract({...cfg,functionName:"mountSeed"}),
      ])
      mountSeed=String(seed)
      mount={ready,credit}
      pending=campaignMedia({...emptyDraft,title:name,mountSeed},credit).image
    }
  } catch { mediaUnavailable=true }
  const fields = { ...emptyDraft, mountSeed, title: name, description, minimum: String(min), price: formatEther(price),
    floor: formatEther(floor), limit: String(limit), reserve: String(limit ? cap - limit : reserved),
    duration: String(duration / BigInt(scale)), stream: String(stream / BigInt(scale)), wallet: String(wallet),
    advance: String(advance / 100), royalty: String(royalty / 100) }

  return { project, address, fields, mount, mediaUnavailable, pending, artwork, animation,
    sale: { scale, grace:Number(grace), feeBps:fee, phase: phases[state], now: Number(block.timestamp), sold, start: Number(start), end: Number(end),
      streamStart: Number(streamStart), streamEnd: Number(streamEnd), completed: !!done, publicOpen,
      publicPrice, capacity, spots, firstPublic, refund, cap } }
}

export type Action = "mint" | "mintPublic" | "remint" | "finalize" | "refund" | "exit"
export function transaction(c: Campaign, action: Action, id = 0n, quantity = 1n) {
  const current = offer(c.fields, c.sale)
  const remaining = action==="mintPublic"?c.sale.capacity:BigInt(c.fields.limit||0)-c.sale.sold
  if(quantity<1n || (quantity!==1n&&action!=="mint"&&action!=="mintPublic") ||
      ((action==="mintPublic"||action==="mint"&&Number(c.fields.limit)>0)&&quantity>remaining) ||
      ((action==="mint"||action==="mintPublic")&&Number(c.fields.wallet)>0&&quantity>BigInt(c.fields.wallet)))
    throw Error("Check the quantity.")
  const abi = collectorAbi
  const to = c.project
  if (action === "exit" || action === "refund") {
    if (id < 1n || (action === "refund" ? c.sale.phase !== "failed" :
      !c.sale.refund || (c.sale.publicOpen && id >= c.sale.firstPublic))) throw Error("Refund unavailable")
    return { to, data: encodeFunctionData({ abi, functionName: action, args: [id] }), value: 0n }
  }
  if (action === "finalize") {
    if (c.sale.phase !== "closed") throw Error("Sale already settled")
    return { to, data: encodeFunctionData({ abi, functionName: action }), value: 0n }
  }
  if (current?.method !== action) throw Error("Sale changed")
  const data = action === "remint" ? encodeFunctionData({ abi, functionName: action })
    : encodeFunctionData({ abi, functionName: action, args: [quantity] })
  return { to, data, value: current.price*quantity }
}
