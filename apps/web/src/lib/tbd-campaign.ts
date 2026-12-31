import { encodeFunctionData, isAddressEqual, keccak256, parseAbi, parseEventLogs, stringToHex, type Address, type PublicClient, type TransactionReceipt } from "viem"
import { sepolia } from "viem/chains"
import { basisPoints, calculate, EXIT_GRACE_DAYS, FEE_BPS, type Fields } from "./tbd-draft.ts"
import { tokenPreview } from "../components/tbd/token-preview.js"

// Sepolia rehearsal only. Match contracts/deployments.sepolia.json and the reviewed fee settings.
export const factory = "0xB80E364F66938E315E2f124d2BBf140D8c0c59a7"
const implementation = "0x89046F5C1d957805140b9a79ded9d2740Bb8b231"
const rendererImplementation = "0x94d64a87ABffc1b03505c9265257096BC3C6acf9"
const feeRecipient = "0xea194A186EBe76A84E2B2027f5f23F81939c05AD"
const day = 86400n
const grace = BigInt(EXIT_GRACE_DAYS) * day

export const campaignAbi = parseAbi([
  "struct Terms { string name; string symbol; address artist; address feeRecipient; uint256 earlyPrice; uint256 minPublicPrice; uint256 minCopies; uint256 earlyLimit; uint256 cap; uint256 publicAllotment; uint256 maxPerAddress; uint64 windowStart; uint64 windowLength; uint64 streamLength; uint64 exitGrace; uint16 advanceBps; uint16 feeBps; uint16 royaltyBps; }",
  "function create(Terms t) returns (address project, address renderer)",
  "event ProjectCreated(address indexed project, address indexed artist, address indexed creator, address renderer, address implementation)",
  "function paused() view returns (bool)",
  "function implementation() view returns (address)",
  "function rendererImplementation() view returns (address)",
  "function feeRecipient() view returns (address)",
  "function feeBps() view returns (uint16)",
  "function exitGrace() view returns (uint64)",
  "function setProject(string description, string pendingImage)",
  "function artist() view returns (address)",
  "function renderer() view returns (address)",
  "function description() view returns (string)",
  "function pendingImage() view returns (string)",
  "function activated() view returns (bool)",
  "function activate(address payout)",
])

export function campaignTerms(d: Fields, artist: Address) {
  const { errors, unit, floor, count } = calculate(d)
  if (Object.keys(errors).length || !d.title.trim()) throw Error("Check the title and sale terms.")
  const earlyLimit = BigInt(d.limit || 0)
  const reserve = BigInt(d.reserve || 0)
  return {
    name: d.title.trim(), symbol: "TBD", artist, feeRecipient, earlyPrice: unit, minPublicPrice: floor,
    minCopies: count, earlyLimit, cap: earlyLimit ? earlyLimit + reserve : 0n,
    publicAllotment: earlyLimit ? 0n : reserve, maxPerAddress: BigInt(d.wallet || 0),
    windowStart: 0n, windowLength: BigInt(d.duration) * day, streamLength: BigInt(d.stream) * day,
    exitGrace: grace, advanceBps: Number(basisPoints(d.advance)), feeBps: Number(FEE_BPS),
    royaltyBps: Number(basisPoints(d.royalty || "0")),
  } as const
}

// The deployed renderer shares one image. The ERC721 name supplies each copy's number.
export function campaignMedia(d: Fields, artist: string) {
  const svg = tokenPreview(d.title.trim(), artist, "0", Number(d.mountSeed))
  const image = "data:image/svg+xml;base64," + btoa(Array.from(new TextEncoder().encode(svg), b => String.fromCharCode(b)).join(""))
  const description = [d.work, d.purpose, d.notes].map(s => s.trim()).filter(Boolean).join("\n\n")
  return { image, description }
}

export function campaignKey(d: Fields, artist: Address) {
  const input = encodeFunctionData({ abi: campaignAbi, functionName: "create", args: [campaignTerms(d, artist)] })
  return "pnd:tbd:" + sepolia.id + ":" + factory + ":" + keccak256(stringToHex(input + ":" + d.mountSeed))
}

export async function checkFactory(client: PublicClient) {
  if (await client.getChainId() !== sepolia.id) throw Error("Wrong network")
  const read = { address: factory, abi: campaignAbi } as const
  if (await client.readContract({ ...read, functionName: "paused" })) return "paused"
  const [token, renderer, recipient, fee, exit] = await Promise.all([
    client.readContract({ ...read, functionName: "implementation" }),
    client.readContract({ ...read, functionName: "rendererImplementation" }),
    client.readContract({ ...read, functionName: "feeRecipient" }),
    client.readContract({ ...read, functionName: "feeBps" }),
    client.readContract({ ...read, functionName: "exitGrace" }),
  ])
  return isAddressEqual(token, implementation) && isAddressEqual(renderer, rendererImplementation)
    && isAddressEqual(recipient, feeRecipient) && BigInt(fee) === FEE_BPS && exit === grace ? "ready" : "changed"
}

export function createdProject(receipt: TransactionReceipt, account: Address) {
  const [event] = parseEventLogs({
    abi: campaignAbi, eventName: "ProjectCreated",
    logs: receipt.logs.filter(log => isAddressEqual(log.address, factory)),
  })
  if (receipt.status !== "success" || !event || !isAddressEqual(event.args.creator, account)
    || !isAddressEqual(event.args.artist, account) || !isAddressEqual(event.args.implementation, implementation)) {
    throw Error("Unexpected campaign receipt")
  }
  return event.args
}

export type CampaignProgress = { creation?: `0x${string}`; pending?: `0x${string}` }

// Reconstruct the next action from the factory receipt and current onchain state.
// Never use a project address supplied by local storage as a transaction target.
export async function campaignStep(client: PublicClient, d: Fields, artist: string, account: Address | undefined, progress: CampaignProgress) {
  if (!progress.creation || !account) {
    const availability = await checkFactory(client)
    if (availability !== "ready") return { stage: availability } as const
    if (!account) return { stage: "connect" } as const
    return { stage: "create", to: factory, data: encodeFunctionData({
      abi: campaignAbi, functionName: "create", args: [campaignTerms(d, account)],
    }) } as const
  }
  if (await client.getChainId() !== sepolia.id) throw Error("Wrong network")
  const receipt = await client.getTransactionReceipt({ hash: progress.creation })
  const { project, renderer } = createdProject(receipt, account)
  const tx = await client.getTransaction({ hash: progress.creation })
  const expected = encodeFunctionData({ abi: campaignAbi, functionName: "create", args: [campaignTerms(d, account)] })
  if (tx.input !== expected || !tx.to || !isAddressEqual(tx.to, factory)) throw Error("Different campaign terms")
  const token = { address: project, abi: campaignAbi } as const
  const [owner, currentRenderer, live] = await Promise.all([
    client.readContract({ ...token, functionName: "artist" }),
    client.readContract({ ...token, functionName: "renderer" }),
    client.readContract({ ...token, functionName: "activated" }),
  ])
  if (!isAddressEqual(owner, account) || !isAddressEqual(currentRenderer, renderer)) throw Error("Campaign changed")
  if (live) return { stage: "activated", project } as const
  const { description, image } = campaignMedia(d, artist)
  const media = { address: renderer, abi: campaignAbi } as const
  const [currentText, currentImage] = await Promise.all([
    client.readContract({ ...media, functionName: "description" }),
    client.readContract({ ...media, functionName: "pendingImage" }),
  ])
  if (currentText !== description || currentImage !== image) {
    return { stage: "details", project, to: renderer, data: encodeFunctionData({
      abi: campaignAbi, functionName: "setProject", args: [description, image],
    }) } as const
  }
  return { stage: "activate", project, to: project, data: encodeFunctionData({
    abi: campaignAbi, functionName: "activate", args: [account],
  }) } as const
}
