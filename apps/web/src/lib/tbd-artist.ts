import { encodeFunctionData, getAddress, isAddress, isAddressEqual, parseAbi, zeroAddress, type Address, type PublicClient } from "viem"
import { campaignAbi } from "./tbd-campaign.ts"
import { readCampaign, type Campaign } from "./tbd-collector.ts"
import { calculate } from "./tbd-draft.ts"

export const artistAbi = parseAbi([
  "function renderer() view returns (address)",
  "function payout() view returns (address)",
  "function pendingArtist() view returns (address)",
  "function claimable() view returns (uint256)",
  "function liveEarly() view returns (uint256)",
  "function rendererFrozen() view returns (bool)",
  "function artworkLocked() view returns (bool)",
  "function activate(address)",
  "function setProject(string,string)",
  "function finalize()",
  "function claim() returns (uint256)",
  "function complete()",
  "function note(string,string)",
  "function setArtwork(string,string)",
  "function lockArtwork()",
  "function freezeRenderer()",
  "function openPublic(uint256)",
  "function setPublicPrice(uint256)",
  "function setPayout(address)",
  "function transferArtist(address)",
  "function acceptArtist()",
  "event Note(uint256 indexed index,address indexed artist,string text,string mediaURI)",
  "event Claimed(address indexed to,uint256 fromEscrow,uint256 fromPublicSale)",
])

export type Management = {
  renderer: Address; payout: Address; pendingArtist: Address
  available: bigint; liveEarly: bigint; locked: boolean; frozen: boolean
}
export type Project = Campaign & { management: Management }
export type Change =
  | { kind: "note"; text: string; media: string }
  | { kind: "setProject"; description: string; pending: string; credit?: string }
  | { kind: "setArtwork"; image: string; animation: string }
  | { kind: "openPublic" | "setPublicPrice"; price: bigint }
  | { kind: "setPayout" | "transferArtist"; address: string }
  | { kind: "activate" | "claim" | "complete" | "finalize" | "lockArtwork" | "freezeRenderer" | "acceptArtist" }

export async function readProject(client: PublicClient, project: Address): Promise<Project> {
  const block = await client.getBlock()
  const c = await readCampaign(client, project, block)
  const token = { address: project, abi: artistAbi } as const
  const [renderer, payout, pendingArtist, available, liveEarly, frozen] = await client.multicall({
    blockNumber: block.number, allowFailure: false, contracts: [
      { ...token, functionName: "renderer" }, { ...token, functionName: "payout" },
      { ...token, functionName: "pendingArtist" }, { ...token, functionName: "claimable" },
      { ...token, functionName: "liveEarly" }, { ...token, functionName: "rendererFrozen" },
    ],
  })
  const locked = await client.readContract({ abi: artistAbi, address: renderer, functionName: "artworkLocked", blockNumber: block.number }).catch(() => { c.mediaUnavailable=true; return false })
  return { ...c, management: { renderer, payout, pendingArtist, available, liveEarly, frozen, locked } }
}

export function campaignStatus(c: Campaign) {
  if (c.sale.phase === "inactive") return "Not started"
  if (c.sale.phase === "scheduled") return "Scheduled"
  if (c.sale.phase === "open") return c.sale.sold >= BigInt(c.fields.minimum) ? "Goal reached" : "Funding"
  if (c.sale.phase === "closed") return "Awaiting settlement"
  if (c.sale.phase === "failed") return "Unfunded"
  if (c.sale.completed) return "Completed"
  return c.artwork || c.animation ? "Published" : "In progress"
}

export function validMedia(uri: string) {
  return /^(https|ipfs|ar):\/\/[^\s/][^\s]*$/i.test(uri)
}

export function artistRequest(c: Project, account: Address, change: Change) {
  const { sale, management: m, project: to } = c
  const abi = artistAbi
  const funded = sale.phase === "streaming" || sale.phase === "ended"
  const published = !!(c.artwork || c.animation)
  const name = change.kind
  if (!isAddressEqual(account, name === "acceptArtist" ? m.pendingArtist : c.address) || isAddressEqual(account, zeroAddress))
    throw Error("Connect the artist wallet.")
  switch (change.kind) {
    case "note":
      if (!change.text.trim() || (change.media && !validMedia(change.media))) throw Error("Check the update and attachment.")
      return { to, data: encodeFunctionData({ abi, functionName: "note", args: [change.text.trim(), change.media] }) }
    case "setProject":
      if (m.locked || c.mediaUnavailable) throw Error("Artwork settings unavailable.")
      if (c.mount && !c.mount.ready && sale.phase==="inactive") {
        if (!change.credit || change.credit.length>72) throw Error("Check the artist credit.")
        return {to:m.renderer, data:encodeFunctionData({abi:campaignAbi,functionName:"setEdition",
          args:[change.description,change.credit.normalize("NFC"),Number(c.fields.mountSeed)]})}
      }
      if (c.mount) return {to:m.renderer, data:encodeFunctionData({abi,functionName:"setProject",args:[change.description,""]})}
      if (!change.pending || (c.pending && c.pending !== change.pending)) throw Error("Check the project image.")
      return { to: m.renderer, data: encodeFunctionData({ abi, functionName: "setProject", args: [change.description, change.pending] }) }
    case "setArtwork":
      if (!funded || m.locked || !validMedia(change.image) || (change.animation && !validMedia(change.animation)))
        throw Error("Check the artwork and animation URLs.")
      return { to: m.renderer, data: encodeFunctionData({ abi, functionName: "setArtwork", args: [change.image, change.animation] }) }
    case "setPayout":
    case "transferArtist": {
      if (!isAddress(change.address) || (change.kind === "setPayout" && isAddressEqual(change.address, zeroAddress)) ||
          isAddressEqual(change.address, to) || (change.kind === "transferArtist" && isAddressEqual(change.address, account)))
        throw Error("Check the destination address.")
      return { to, data: encodeFunctionData({ abi, functionName: change.kind, args: [getAddress(change.address)] }) }
    }
    case "openPublic":
    case "setPublicPrice":
      if (!funded || (name === "openPublic") === sale.publicOpen || change.price < calculate(c.fields).floor)
        throw Error("Check the sale price and availability.")
      return { to, data: encodeFunctionData({ abi, functionName: change.kind, args: [change.price] }) }
    case "activate":
      if (sale.phase !== "inactive" || c.mediaUnavailable || (c.mount ? !c.mount.ready : !c.pending)) throw Error("Save the campaign details first.")
      return { to, data: encodeFunctionData({ abi, functionName: "activate", args: [m.payout === zeroAddress ? account : m.payout] }) }
    default:
      if ((name === "finalize" && sale.phase !== "closed") || (name === "claim" && !m.available) ||
          (name === "complete" && (!funded || !published || sale.completed)) ||
          (name === "lockArtwork" && (!published || m.locked)) ||
          (name === "freezeRenderer" && (!m.locked || m.frozen))) throw Error("This action is no longer available.")
      return { to: name === "lockArtwork" ? m.renderer : to, data: encodeFunctionData({ abi, functionName: change.kind }) }
  }
}
