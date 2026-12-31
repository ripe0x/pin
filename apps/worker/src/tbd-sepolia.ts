import { createPublicClient, http, parseAbiItem, type Address } from "viem"
import { sepolia } from "viem/chains"
import { sql } from "./db.ts"

const factory = "0xB80E364F66938E315E2f124d2BBf140D8c0c59a7"
const created = parseAbiItem("event ProjectCreated(address indexed project,address indexed artist,address indexed creator,address renderer,address implementation)")
const transfer = parseAbiItem("event Transfer(address indexed from,address indexed to,uint256 indexed tokenId)")
const note = parseAbiItem("event Note(uint256 indexed index,address indexed artist,string text,string mediaURI)")

// Opt in separately from the mainnet worker. Only follow factory deployments.
// Keep a single cursor for discovery and history, including same-block mints.
export function startTbdHistory(url: string) {
  const client = createPublicClient({ chain: sepolia, transport: http(url) })
  async function tick() {
    let delay = 30000
    try {
      if (await client.getChainId() !== sepolia.id) throw Error("Expected Sepolia")
      const tip = (await client.getBlock({ blockTag: "finalized" })).number
      const [last] = await sql`select height from tbd_sepolia_cursor where factory = ${factory}`
      const fromBlock = last ? BigInt(last.height) + 1n : 12444639n
      if (fromBlock > tip) return
      const toBlock = tip > fromBlock + 1999n ? fromBlock + 1999n : tip
      const projects = await client.getLogs({ address: factory, event: created, fromBlock, toBlock, strict: true })
      const known = await sql`select project from tbd_sepolia_projects where factory = ${factory}`
      const addresses: Address[] = [...known.map(r => r.project as Address), ...projects.map(p => p.args.project)]
      const events: { at: bigint; log: { address: Address } & ({ eventName: "Transfer"; args: { tokenId: bigint; to: Address } } | { eventName: "Note"; args: { index: bigint; text: string; mediaURI: string } }) }[] = []
      for (let i = 0; i < addresses.length; i += 50) {
        const logs = await client.getLogs({ address: addresses.slice(i, i + 50), events: [transfer, note], strict: true, fromBlock, toBlock })
        for (const log of logs) {
          const at = log.eventName === "Note" ? (await client.getBlock({ blockNumber: log.blockNumber })).timestamp : 0n
          events.push({ log, at })
        }
      }
      await sql.begin(async tx => {
        const updated = await tx`insert into tbd_sepolia_cursor (factory,height) values (${factory},${String(toBlock)})
          on conflict (factory) do update set height = excluded.height where tbd_sepolia_cursor.height = ${String(fromBlock - 1n)} returning height`
        if (!updated.length) return
        for (const p of projects) await tx`insert into tbd_sepolia_projects values (${p.args.project.toLowerCase()},${factory}) on conflict do nothing`
        for (const { log, at } of events) {
          const project = log.address.toLowerCase()
          if (log.eventName === "Transfer") {
            await tx`insert into tbd_sepolia_copies values (${project},${String(log.args.tokenId)},${log.args.to.toLowerCase()})
              on conflict (project,token) do update set holder = excluded.holder`
          } else {
            await tx`insert into tbd_sepolia_notes values (${project},${String(log.args.index)},to_timestamp(${Number(at)}),
              ${log.args.text.replaceAll("\0","")},${log.args.mediaURI.replaceAll("\0","")}) on conflict do nothing`
          }
        }
      })
      if (toBlock < tip) delay = 250
    } catch (err) {
      console.error("[tbd] Sepolia history sync failed", (err as Error).name)
    } finally {
      setTimeout(tick, delay).unref()
    }
  }
  void tick()
}
