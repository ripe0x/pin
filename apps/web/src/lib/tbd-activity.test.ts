import {test} from "node:test"
import assert from "node:assert/strict"
import {summarize} from "./tbd-activity.ts"

test("a repeat recipient keeps their original contribution when another wallet returns a transferred copy",()=>{
  const s=summarize([
    {kind:"early",qty:3,who:"0xA",amount:"300",at:1},
    {kind:"early",qty:1,who:"0xb",amount:"100",at:2},
    {kind:"exit",who:"0xc",amount:"43",at:3},
    {kind:"remint",qty:1,who:"0xa",amount:"100",at:4},
    {kind:"public",qty:2,who:"0xa",amount:"400",at:5},
    {kind:"public",qty:1,who:"0xa",amount:"300",at:6},
  ],3)
  assert.equal(s.people.length,2)
  assert.equal(s.people[0].copies,7)
  assert.equal(s.people[0].amount,1100n)
  assert.equal(s.people[0].returned,0)
  assert.equal(s.feed.filter(x=>x.kind==="goal").length,1)
  assert.equal(s.feed[0].at,6)
  assert.equal(s.returns,43n)
  assert.equal(s.sales,1200n)
  assert.equal(s.fees,36n)
})
test("a missed goal keeps direct purchases visible after full refunds",()=>{
  const s=summarize([{kind:"early",qty:1,amount:"100",who:"x",at:1},{kind:"failed",at:2},
    {kind:"refund",amount:"100",who:"x",at:3}],2)
  assert.equal(s.people[0].returned,1)
  assert.equal(s.sales-s.returns,0n)
  assert.equal(s.fees,0n)
  assert.ok(!s.feed.some(e=>e.kind==="goal"))
})
