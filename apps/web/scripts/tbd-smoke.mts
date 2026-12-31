// Local Anvil only. Exercise the actual app builders, decoded logs, and worker against disposable Postgres.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createPublicClient, http, parseAbi, encodeFunctionData, type Address, type Hex } from "viem"
import { sepolia } from "viem/chains"
import { emptyDraft } from "../src/lib/tbd-draft.ts"
import { campaignStep } from "../src/lib/tbd-campaign.ts"
import { readProject, artistRequest, type Change } from "../src/lib/tbd-artist.ts"
import { transaction } from "../src/lib/tbd-collector.ts"
import { startTbdHistory } from "../../worker/src/tbd-sepolia.ts"
import { sql } from "../../worker/src/db.ts"
const url = process.env.TBD_SEPOLIA_RPC_URL!
assert.equal(url,"http://127.0.0.1:18545")
assert.equal(new URL(process.env.DATABASE_URL!).hostname,"127.0.0.1")
assert.equal(new URL(process.env.DATABASE_URL!).port,"15432")
const client = createPublicClient({chain:sepolia,transport:http(url),cacheTime:0,pollingInterval:50})
assert.match(await client.request({method:"web3_clientVersion"}),/anvil/i)
const bytecode=readFileSync("node_modules/viem/constants/contracts.ts","utf8").match(/multicall3Bytecode =\s*.((?:0x)[a-f0-9]+)/i)![1]
const runtime=await client.request({method:"eth_call",params:[{data:bytecode as Hex},"latest"]})
await client.request({method:"anvil_setCode",params:[sepolia.contracts.multicall3.address,runtime]} as never)
const [artist,a,b,c] = await client.request({method:"eth_accounts"})
async function send(from:Address,r:{to:Address;data:Hex;value?:bigint}) {
  const gas=await client.estimateGas({account:from,to:r.to,data:r.data,value:r.value??0n})
  const hash=await client.request({method:"eth_sendTransaction",params:[{from,to:r.to,data:r.data,
    gas:("0x"+(gas*2n).toString(16)) as Hex,value:("0x"+(r.value??0n).toString(16)) as Hex}]})
  const receipt=await client.waitForTransactionReceipt({hash,timeout:5000})
  assert.equal(receipt.status,"success")
  return hash
}
async function jump(seconds:number) {
  await client.request({method:"evm_increaseTime",params:[seconds]} as never)
  await client.request({method:"evm_mine",params:[]} as never)
}
assert.equal((await sql`select * from tbd_sepolia_cursor`).length,0,"Use a fresh database")
async function create(title:string,limit:string){
  const d={...emptyDraft,title,limit,description:"Test edition",mountSeed:"21",reserve:"2",wallet:"2"}
  const progress:{creation?:Hex}={}
  const check=()=>campaignStep(client,d,"ripe.eth",artist,progress)
  for(const stage of ["create","details","activate"]){
    const step=await check()
    assert.equal(step.stage,stage)
    assert.ok("data" in step && step.data && step.to)
    const hash=await send(artist,step)
    if(stage==="create")progress.creation=hash
  }
  const step=await check()
  assert.equal(step.stage,"activated")
  const p=step.project
  const read=()=>readProject(client,p)
  const r=await read()
  assert.equal(r.mount?.credit,"ripe.eth")
  assert.equal(r.fields.mountSeed,"21")
  assert.equal(r.sale.end-r.sale.start,480)
  const act=async(change:Change)=>send(artist,artistRequest(await read(),artist,change))
  return {read,act,p}
}
const {read,act,p}=await create("A Short History of Everything That Never Happened","3")
await send(a,transaction(await read(),"mint",0n,2n))
await send(b,transaction(await read(),"mint"))
const abi=parseAbi(["function tokenURI(uint256) view returns(string)","function transferFrom(address,address,uint256)","function claimFee()"])
const image=async(id:bigint)=>{
  const uri=await client.readContract({address:p,abi,functionName:"tokenURI",args:[id]})
  return JSON.parse(Buffer.from(uri.split(",")[1],"base64").toString()).image
}
assert.match(await image(1n),/^data:image\/svg\+xml;base64,/)
assert.notEqual(await image(1n),await image(2n))
await send(a,transaction(await read(),"finalize"))
const funded=await read()
assert.equal(funded.sale.streamEnd-funded.sale.streamStart,1800)
await act({kind:"claim"})
await act({kind:"note",text:"In progress",media:""})
await send(a,{to:p,data:encodeFunctionData({abi,functionName:"transferFrom",args:[a,c,1n]})})
await jump(60)
await send(c,transaction(await read(),"exit",1n))
await send(c,transaction(await read(),"remint"))
await startTbdHistory(url,true)
for(const image of ["ipfs://work","ipfs://revision"])await act({kind:"setArtwork",image,animation:""})
assert.equal(await image(2n),"ipfs://revision")
await act({kind:"openPublic",price:2000000000000000n})
await send(b,transaction(await read(),"mintPublic"))
await act({kind:"complete"})
const done=await read()
assert.equal(done.sale.streamEnd-done.sale.now,300)
await jump(301)
assert.equal((await read()).sale.refund,0n)
await act({kind:"claim"})
await send(c,{to:p,data:encodeFunctionData({abi,functionName:"claimFee"})})
assert.equal(await client.getBalance({address:p}),0n)
console.log("Funded, numbered renders, transfer, exit, remint, publication, public sale, claims and completion passed")
const missed=await create("Missed","")
const original=await missed.read()
const degraded={...client,readContract:async (opts:any)=>{if(opts.functionName==="pendingImage"||opts.functionName==="artworkLocked")throw Error("No media");return client.readContract(opts)}} as typeof client
await send(a,transaction(await missed.read(),"mint"))
await jump(481)
await send(b,transaction(await missed.read(),"finalize"))
const broken=await readProject(degraded,original.project)
assert.equal(broken.mediaUnavailable,true)
await send(a,transaction(broken,"refund",1n))
assert.equal(await client.getBalance({address:missed.p}),0n)
const late=await create("Pending","2")
await send(a,transaction(await late.read(),"mint",0n,2n))
await send(a,transaction(await late.read(),"finalize"))
await jump(1801)
assert.equal((await late.read()).sale.phase,"ended")
assert.equal((await late.read()).artwork,"")
await startTbdHistory(url,true)
await startTbdHistory(url,true)
const events=await sql`select * from tbd_sepolia_activity order by height,seq`
console.log(events.map(e=>e.kind))
for(const kind of ["start","early","funded","note","exit","remint","art","opened","public","complete","failed","refund"])
  assert.ok(events.some(e=>e.kind===kind),kind)
assert.equal(events.filter(e=>e.kind==="start").length,3)
assert.equal(events.find(e=>e.kind==="remint")?.amount,"1000000000000000")
assert.equal(events.find(e=>e.kind==="public")?.amount,"2000000000000000")
assert.equal((await sql`select * from tbd_sepolia_claims`).length,2)
assert.equal((await sql`select * from tbd_sepolia_projects`).length,3)
await sql.end()
console.log("Failed campaign, refund, natural expiration, worker and database replay passed")
