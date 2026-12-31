import postgres from "postgres"
import {readFileSync} from "node:fs"
import {createPublicClient,http,isAddress,parseAbi} from "viem"
import {sepolia} from "viem/chains"
import assert from "node:assert/strict"
const env=process.env
const address=env.NEXT_PUBLIC_TBD_FACTORY?.toLowerCase()
assert.equal(env.NEXT_PUBLIC_USE_SEPOLIA,"1")
assert.equal(env.NEXT_PUBLIC_TBD_REHEARSAL,"1")
assert.ok(isAddress(address) && env.TBD_SEPOLIA_RPC_URL && env.TBD_DATABASE_URL && env.TBD_DATABASE_URL===env.DATABASE_URL)
const client=createPublicClient({chain:sepolia,transport:http(env.TBD_SEPOLIA_RPC_URL)})
assert.equal(await client.getChainId(),sepolia.id)
const abi=parseAbi(["function implementation() view returns(address)","function rendererImplementation() view returns(address)",
 "function feeRecipient() view returns(address)","function exitGrace() view returns(uint64)","function feeBps() view returns(uint16)","function paused() view returns(bool)"])
const read=functionName=>client.readContract({address,abi,functionName})
assert.equal((await read("implementation")).toLowerCase(),"0x89046f5c1d957805140b9a79ded9d2740bb8b231")
assert.equal((await read("rendererImplementation")).toLowerCase(),env.NEXT_PUBLIC_TBD_RENDERER.toLowerCase())
assert.equal((await read("feeRecipient")).toLowerCase(),"0xea194a186ebe76a84e2b2027f5f23f81939c05ad")
assert.equal(await read("exitGrace"),300n)
assert.equal(await read("feeBps"),300)
const start=BigInt(env.TBD_START_BLOCK)
assert.ok(start>0n&&start<=await client.getBlockNumber())
assert.ok(await client.getCode({address,blockNumber:start}) && !await client.getCode({address,blockNumber:start-1n}),"Check the factory deployment block")
console.log("Verified Sepolia",address,await read("paused")?"Creation paused":"Creation open")
const sql=postgres(env.DATABASE_URL,{max:1,prepare:false,ssl:"prefer"})
try {
  await sql.begin(async tx=>{
    const [check]=await tx`select to_regclass('public.tbd_rehearsal_instance') as marker,
      exists(select 1 from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p','v','m','f')) as occupied`
    if(!check.marker){
      assert.ok(!check.occupied,"Use an empty database dedicated to this rehearsal")
      await tx`create table tbd_rehearsal_instance(factory text primary key)`
      await tx`insert into tbd_rehearsal_instance values(${address})`
      for(const file of ["006_ens_identities","034_tbd_sepolia","035_tbd_artist","036_tbd_activity","037_tbd_rehearsal"]){
        await tx.unsafe(readFileSync(new URL("../../../db/migrations/"+file+".sql",import.meta.url),"utf8"))
      }
    }else{
      const [instance]=await tx`select factory from tbd_rehearsal_instance`
      assert.equal(instance.factory,address,"Use the database provisioned for this factory")
    }
  })
} finally {await sql.end()}
