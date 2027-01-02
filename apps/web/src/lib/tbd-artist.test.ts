import test from "node:test"
import assert from "node:assert/strict"
import { decodeFunctionData, zeroAddress, parseEther } from "viem"
import { artistAbi, artistRequest, campaignStatus, type Project } from "./tbd-artist.ts"
import { emptyDraft } from "./tbd-draft.ts"
import { previewSale } from "./tbd-collector.ts"

const owner = "0x0000000000000000000000000000000000000001"
const next = "0x0000000000000000000000000000000000000002"
const fields = { ...emptyDraft, title: "Minutes", floor: "0.06" }
function project(): Project {
  return {
    fields, address: owner, project: "0x0000000000000000000000000000000000000003",
    pending:"ipfs://pending", animation:"", artwork:"",
    sale:{...previewSale(fields),phase:"streaming",sold:30n,cap:40n,capacity:10n},
    management:{available:1n,renderer:"0x0000000000000000000000000000000000000004",
      frozen:false,locked:false,payout:owner,pendingArtist:next,liveEarly:30n},
  }
}

test("artist control stays with the artist until the recipient accepts",()=>{
  const p = project()
  assert.throws(()=>artistRequest(p,next,{kind:"claim"}))
  assert.throws(()=>artistRequest(p,owner,{kind:"acceptArtist"}))
  assert.equal(artistRequest(p,next,{kind:"acceptArtist"}).to,p.project)
  assert.throws(()=>artistRequest(p,owner,{kind:"setPayout",address:zeroAddress}))
  assert.equal(artistRequest(p,owner,{kind:"transferArtist",address:zeroAddress}).to,p.project)
})

test("publication, completion, and both locks remain independent",()=>{
  const p = project()
  const art = {kind:"setArtwork",image:"ipfs://image",animation:""} as const
  assert.throws(()=>artistRequest(p,owner,{kind:"complete"}))
  assert.equal(artistRequest(p,owner,art).to,p.management.renderer)
  p.artwork=art.image
  assert.equal(artistRequest(p,owner,{kind:"complete"}).to,p.project)
  p.sale.completed=true
  assert.throws(()=>artistRequest(p,owner,{kind:"complete"}))
  assert.equal(artistRequest(p,owner,art).to,p.management.renderer)
  assert.throws(()=>artistRequest(p,owner,{kind:"freezeRenderer"}))
  assert.equal(artistRequest(p,owner,{kind:"lockArtwork"}).to,p.management.renderer)
  p.management.locked=true
  assert.throws(()=>artistRequest(p,owner,art))
  assert.equal(artistRequest(p,owner,{kind:"freezeRenderer"}).to,p.project)
  p.management.frozen=true
  assert.throws(()=>artistRequest(p,owner,{kind:"freezeRenderer"}))
})

test("claiming, settlement, and later sales respect the campaign state",()=>{
  const p=project()
  const price=parseEther("0.06")
  assert.throws(()=>artistRequest(p,owner,{kind:"openPublic",price:price-1n}))
  assert.equal(artistRequest(p,owner,{kind:"openPublic",price}).to,p.project)
  p.sale.publicOpen=true
  assert.throws(()=>artistRequest(p,owner,{kind:"openPublic",price}))
  assert.equal(artistRequest(p,owner,{kind:"setPublicPrice",price}).to,p.project)
  assert.throws(()=>artistRequest(p,owner,{kind:"finalize"}))
  p.management.available=0n
  assert.throws(()=>artistRequest(p,owner,{kind:"claim"}))
  p.sale.phase="closed"
  assert.equal(campaignStatus(p),"Awaiting settlement")
  assert.equal(artistRequest(p,owner,{kind:"finalize"}).to,p.project)
})

test("updates are sent to the token and preserve text and media",()=>{
  const p=project()
  const note={kind:"note",text:"First hour",media:"ipfs://hour"} as const
  const req=artistRequest(p,owner,note)
  assert.equal(req.to,p.project)
  assert.deepEqual(decodeFunctionData({abi:artistAbi,data:req.data}).args,[note.text,note.media])
  assert.throws(()=>artistRequest(p,owner,{...note,media:"javascript:foo"}))
  assert.throws(()=>artistRequest(p,owner,{...note,text:" "}))
})
