import { test } from "node:test"
import assert from "node:assert/strict"
import { decodeFunctionData, type PublicClient } from "viem"
import { emptyDraft } from "./tbd-draft.ts"
import { campaignMedia, implementation } from "./tbd-campaign.ts"
import { availability, collectorAbi, mediaUrl, offer, previewSale, readCampaign, transaction, type Campaign } from "./tbd-collector.ts"
import { shareImage } from "./tbd-share.ts"
import sharp from "sharp"

const project = "0x1111111111111111111111111111111111111111"
const fields = { ...emptyDraft, title: "Minutes", limit: "50", reserve: "10", floor: "0.06" }
function example(): Campaign {
  return { project, address: project, fields, pending: "", artwork: "", animation: "", sale: { ...previewSale(fields), sold: 27n } }
}
test("crossing the funding threshold keeps an open edition available", () => {
  const c = example()
  assert.equal(availability(fields, c.sale), "23 left in this sale · 10 reserved for later · Later sales start at 0.06 ETH")
  const tx = transaction(c, "mint")
  assert.equal(tx.value, 40000000000000000n)
  assert.deepEqual(decodeFunctionData({ abi: collectorAbi, data: tx.data }).args, [1n])
  assert.throws(() => transaction(c, "finalize"))
  c.sale.phase = "closed"
  assert.equal(offer(fields, c.sale), null)
  assert.equal(transaction(c, "finalize").value, 0n)
  assert.throws(() => transaction(c, "mint"))
})
test("only redeem with strict exit or refund and never with a zero value burn", () => {
  const c = example()
  c.sale.phase = "failed"
  assert.equal(transaction(c, "refund", 3n).value, 0n)
  assert.throws(() => transaction(c, "exit", 3n))
  Object.assign(c.sale, { phase: "streaming", refund: 150n, spots: 1n })
  assert.equal(transaction(c, "remint").value, 40000000000000000n)
  assert.throws(() => transaction(c, "refund", 3n))
  Object.assign(c.sale, { publicOpen: true, firstPublic: 40n, spots: 0n, capacity: 2n, publicPrice: 65000000000000000n })
  assert.equal(transaction(c, "mintPublic").value, c.sale.publicPrice)
  assert.throws(() => transaction(c, "remint"))
  assert.throws(() => transaction(c, "exit", 40n))
  assert.equal(transaction(c, "exit", 39n).value, 0n)
  Object.assign(c.sale, { phase: "ended", refund: 0n, capacity: 0n })
  assert.throws(() => transaction(c, "exit", 39n))
  assert.equal(offer(fields, c.sale), null)
})
test("read only the pinned factory implementation and use the actual renderer state", async () => {
  const values: Record<string, unknown> = { implementationOf: implementation, artist: project, renderer: project,
    name: "Minutes", state: 2, windowStart: 10n, windowEnd: 604810n, windowLength: 604800n, streamLength: 7776000n,
    exitGrace: 259200n, advanceBps: 4000, feeBps: 300, royaltyBps: 0, earlyPrice: 40000000000000000n,
    minPublicPrice: 60000000000000000n, minCopies: 25n, earlyLimit: 50n, cap: 60n, earlyMinted: 18n,
    token: project, image: "ipfs://work", animationUrl: "", pendingImage: "ipfs://mount", description: "An idea" }
  const client = { getChainId: async () => 11155111, getBlock: async () => ({ number: 25n, timestamp: 99n }),
    readContract: async ({ functionName }: {functionName: string}) => values[functionName],
    multicall: async ({ contracts, blockNumber }: { contracts: { functionName: string }[]; blockNumber: bigint }) => {
      assert.equal(blockNumber, 25n)
      return contracts.map(v => values[v.functionName] ?? 0n)
    } } as unknown as PublicClient
  const result = await readCampaign(client, project)
  assert.deepEqual(result.fields, { ...fields, description: "An idea", wallet: "0", royalty: "0" })
  assert.equal(result.sale.phase, "open")
  assert.equal(result.artwork, "ipfs://work")
  values.implementationOf = project
  await assert.rejects(readCampaign(client, project), /Unknown campaign/)
})
test("generate the social card locally and reject unsafe links", async () => {
  assert.equal(mediaUrl("javascript:alert(1)"), "")
  assert.equal(mediaUrl("data:text/html,anything"), "")
  const image = campaignMedia(fields, "ripe").image
  const png = await shareImage(fields.title, "ripe", image)
  const meta = await sharp(png).metadata()
  assert.deepEqual([meta.width, meta.height], [1200, 630])
  assert.notDeepEqual(png, await shareImage(fields.title, "ripe", campaignMedia({...fields, mountSeed:"123"}, "ripe").image))
})

test("batch collections use total consideration and respect inventory",()=>{
  const c=example()
  const request=transaction(c,"mint",0n,3n)
  assert.equal(request.value,120000000000000000n)
  assert.deepEqual(decodeFunctionData({abi:collectorAbi,data:request.data}).args,[3n])
  assert.throws(()=>transaction(c,"mint",0n,24n))
  assert.throws(()=>transaction(c,"mint",0n,0n))
  Object.assign(c.sale,{phase:"streaming",spots:1n})
  assert.throws(()=>transaction(c,"remint",0n,2n))
  Object.assign(c.sale,{publicOpen:true,capacity:3n,publicPrice:7n})
  assert.equal(transaction(c,"mintPublic",0n,3n).value,21n)
  assert.throws(()=>transaction(c,"mintPublic",0n,4n))
})
