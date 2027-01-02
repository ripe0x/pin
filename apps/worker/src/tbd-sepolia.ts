import { createPublicClient, http, isAddress, parseAbiItem, type Address } from "viem"
import { sepolia } from "viem/chains"
import { sql } from "./db.ts"

const fast = process.env.NEXT_PUBLIC_TBD_REHEARSAL === "1"
const configured = process.env.NEXT_PUBLIC_TBD_FACTORY?.toLowerCase()
if (fast && (!configured || !isAddress(configured) || !/^[1-9]\d*$/.test(process.env.TBD_START_BLOCK || ""))) {
  throw Error("Missing rehearsal factory or start block")
}
const first = fast ? BigInt(process.env.TBD_START_BLOCK!) : 12444639n
const factory = fast ? configured as Address : "0xB80E364F66938E315E2f124d2BBf140D8c0c59a7"
const created = parseAbiItem("event ProjectCreated(address indexed project,address indexed artist,address indexed creator,address renderer,address implementation)")
const transfer = parseAbiItem("event Transfer(address indexed from,address indexed to,uint256 indexed tokenId)")
const note = parseAbiItem("event Note(uint256 indexed index,address indexed artist,string text,string mediaURI)")

const early = parseAbiItem("event EarlyMinted(address indexed to,uint256 firstId,uint256 quantity)")
const remint = parseAbiItem("event Reminted(uint256 indexed tokenId,address indexed to,uint256 exitValueAtMint)")
const later = parseAbiItem("event PublicMinted(address indexed to,uint256 firstId,uint256 quantity)")
const opened = parseAbiItem("event PublicOpened(uint256 price,uint256 firstPublicId)")
const priceSet = parseAbiItem("event PublicPriceSet(uint256 price)")
const settled = parseAbiItem("event Finalized(bool success,uint256 earlyMinted,uint256 cap,uint64 streamStart,uint64 streamEnd)")
const refund = parseAbiItem("event Refunded(uint256 indexed tokenId,address indexed to,uint256 amount)")
const exit = parseAbiItem("event Exited(uint256 indexed tokenId,address indexed to,uint256 amount)")
const complete = parseAbiItem("event Completed(uint64 at,uint64 streamEnd)")
const start = parseAbiItem("event Activated(address indexed artist,address payout,address renderer,uint64 windowStart,uint64 windowEnd)")
const metadata = parseAbiItem("event BatchMetadataUpdate(uint256 _fromTokenId,uint256 _toTokenId)")
const artwork = parseAbiItem("event ArtworkSet(string image,string animationUrl)")
const claimed = parseAbiItem("event Claimed(address indexed to,uint256 fromEscrow,uint256 fromPublicSale)")
const proposed = parseAbiItem("event ArtistTransferStarted(address indexed artist,address indexed pendingArtist)")
const accepted = parseAbiItem("event ArtistTransferred(address indexed previousArtist,address indexed artist)")

// Opt in separately from the mainnet worker. Only follow factory deployments.
// Keep a single cursor for discovery and history, including same-block mints.
export function startTbdHistory(url: string, once = false) {
  const client = createPublicClient({ chain: sepolia, transport: http(url) })
  async function tick() {
    let delay = fast ? 6000 : 30000
    try {
      if (await client.getChainId() !== sepolia.id) throw Error("Expected Sepolia")
      // Rehearsal only. Follow mined events quickly and verify continuity before advancing.
      // Two blocks behind the head, so a common one-block Sepolia reorg never halts the index.
      const head = (await client.getBlock({ blockTag: fast ? "latest" : "finalized" })).number
      const tip = fast ? head - 2n : head
      const [last] = await sql`select * from tbd_sepolia_cursor where factory = ${factory}`
      if (fast && last && (await client.getBlock({blockNumber: BigInt(last.height)})).hash !== last.block_hash) {
        throw Error("Reorg detected. Rebuild the isolated rehearsal index.")
      }
      const fromBlock = last ? BigInt(last.height) + 1n : first
      if (fromBlock > tip) return
      const toBlock = tip > fromBlock + 1999n ? fromBlock + 1999n : tip
      const anchor = fast ? (await client.getBlock({blockNumber:toBlock})).hash : null
      const projects = await client.getLogs({ address: factory, event: created, fromBlock, toBlock, strict: true })
      const known = await sql`select project from tbd_sepolia_projects where factory = ${factory}`
      const addresses = Array.from(new Set([...known.map(r => r.project as Address), ...projects.map(p => p.args.project.toLowerCase() as Address)]))
      const batch = (address: Address[]) => client.getLogs({
        address, events: [transfer, note, claimed, proposed, accepted,early,remint,later,opened,priceSet,settled,refund,exit,complete,start,metadata], strict: true, fromBlock, toBlock,
      })
      type Entry = { at: bigint; log: Awaited<ReturnType<typeof batch>>[number]; value: bigint; published: boolean }
      const events: Entry[] = []
      const times = new Map<bigint,bigint>()
      const prices = new Map<string,bigint>()
      const publicPrices = new Map<string,bigint>()
      for (let i = 0; i < addresses.length; i += 50) {
        const logs = await batch(addresses.slice(i, i + 50))
        for (const log of logs) {
          const {address,blockNumber:h,eventName:k}=log
          let value=0n, published=false
          if (k === "EarlyMinted" || k === "Reminted") {
            if (!prices.has(address)) prices.set(address,await client.readContract({address,
              abi:[parseAbiItem("function earlyPrice() view returns(uint256)")],functionName:"earlyPrice",blockNumber:toBlock}))
            value=prices.get(address)!
          }
          if (k === "PublicOpened" || k === "PublicPriceSet") publicPrices.set(address,log.args.price)
          if (k === "PublicMinted") {
            if (!publicPrices.has(address)) publicPrices.set(address,await client.readContract({address,
              abi:[parseAbiItem("function publicPrice() view returns(uint256)")],functionName:"publicPrice",blockNumber:h-1n}))
            value=publicPrices.get(address)!
          }
          if (k === "BatchMetadataUpdate") {
            const renderer=await client.readContract({address,abi:[parseAbiItem("function renderer() view returns(address)")],functionName:"renderer",blockNumber:h})
            const updates=await client.getLogs({address:renderer,event:artwork,fromBlock:h,toBlock:h,strict:true})
            published=updates.some(u=>u.transactionHash===log.transactionHash)
            if(!published) continue
          }
          if (k !== "Transfer" && !times.has(h)) times.set(h,(await client.getBlock({blockNumber:h})).timestamp)
          events.push({ log, at:times.get(h)??0n,value,published })
        }
      }
      if (fast && (await client.getBlock({blockNumber:toBlock})).hash !== anchor) throw Error("Chain changed")
      await sql.begin(async tx => {
        const updated = await tx`insert into tbd_sepolia_cursor (factory,height) values (${factory},${String(toBlock)})
          on conflict (factory) do update set height = excluded.height where tbd_sepolia_cursor.height = ${String(fromBlock - 1n)} returning height`
        if (!updated.length) return
        if (fast) await tx`update tbd_sepolia_cursor set block_hash=${anchor} where factory=${factory}`
        for (const p of projects) await tx`insert into tbd_sepolia_projects(project,factory,artist)
          values (${p.args.project.toLowerCase()},${factory},${p.args.artist.toLowerCase()})
          on conflict(project) do update set artist=excluded.artist, pending_artist=null`
        for (const { log, at, value, published } of events) {
          const project = log.address.toLowerCase()
          if (log.eventName === "Transfer") {
            await tx`insert into tbd_sepolia_copies values (${project},${String(log.args.tokenId)},${log.args.to.toLowerCase()})
              on conflict (project,token) do update set holder = excluded.holder`
          } else if (log.eventName === "ArtistTransferStarted") {
            await tx`update tbd_sepolia_projects set pending_artist=${log.args.pendingArtist.toLowerCase()} where project=${project}`
          } else if (log.eventName === "ArtistTransferred") {
            await tx`update tbd_sepolia_projects set artist=${log.args.artist.toLowerCase()}, pending_artist=null where project=${project}`
          } else if (log.eventName === "Claimed") {
            await tx`insert into tbd_sepolia_claims values (${project},${log.transactionHash},${log.logIndex},
              ${String(log.args.fromEscrow + log.args.fromPublicSale)}) on conflict do nothing`
          } else if(log.eventName==="Note") {
            await tx`insert into tbd_sepolia_notes values (${project},${String(log.args.index)},to_timestamp(${Number(at)}),
              ${log.args.text.replaceAll("\0","")},${log.args.mediaURI.replaceAll("\0","")}) on conflict do nothing`
          }
          if(log.eventName==="Completed"||log.eventName==="Finalized"){
            await tx`insert into tbd_sepolia_deadlines values (${project},${String(log.args.streamEnd)})
              on conflict(project) do update set deadline=excluded.deadline`
          }
          const k = log.eventName
          const kind = published ? "art" : k==="Activated" ? "start" : k==="Note" ? "note" :
            k==="EarlyMinted" ? "early" : k==="Reminted" ? "remint" : k==="PublicMinted" ? "public" :
            k==="PublicOpened" ? "opened" : k==="Exited" ? "exit" : k==="Refunded" ? "refund" :
            k==="Completed" ? "complete" : k==="Finalized" ? (log.args.success?"funded":"failed") : null
          if(!kind) continue
          const args=log.args
          const recipient="to" in args ? args.to.toLowerCase() : null
          const quantity="quantity" in args ? args.quantity : recipient ? 1n : 0n
          const amount="amount" in args ? args.amount : value*quantity
          const token="firstId" in args ? String(args.firstId) : "tokenId" in args ? String(args.tokenId) : null
          await tx`insert into tbd_sepolia_activity values (${project},${String(log.blockNumber)},${log.logIndex},
            ${String(at)},${log.transactionHash},${kind},${recipient},${String(quantity)},${String(amount)},${token},
            ${"index" in args?String(args.index):null}) on conflict do nothing`
        }
      })
      if (toBlock < tip) delay = 250
    } catch (err) {
      if (once) throw err
      console.error("[tbd] Sepolia history sync failed", (err as Error).message.startsWith("Reorg") ? (err as Error).message : (err as Error).name)
    } finally {
      if (!once) setTimeout(tick, delay).unref()
    }
  }
  return tick()
}
