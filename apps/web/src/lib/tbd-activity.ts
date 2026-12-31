export type Entry = {
  kind:string; at:number; who?:string; name?:string; avatar?:string; amount?:string; qty?:number
  token?:string; text?:string; media?:string; id?:string; tx?:string
}
export type Ledger = { events:Entry[]; held:Record<string,number> }
export function summarize(events:Entry[], minimum:number) {
  const people = new Map<string,{address:string;name?:string;avatar?:string;copies:number;amount:bigint;returned:number}>()
  const feed:Entry[]=[]
  let early=0, sales=0n, returns=0n, later=0n, fees=0n
  for(const e of events){
    feed.push(e)
    if(!e.who) continue
    const address=e.who.toLowerCase()
    const row=people.get(address)??{address,name:e.name,avatar:e.avatar,copies:0,amount:0n,returned:0}
    const qty=e.qty??1,amount=BigInt(e.amount||0)
    if(e.kind==="exit"||e.kind==="refund"){
      returns+=amount
      row.returned+=qty
    }else if(["early","public","remint"].includes(e.kind)&&qty>0){
      row.copies+=qty
      row.amount+=amount
      sales+=amount
      fees+=amount/BigInt(qty)*3n/100n*BigInt(qty)
      if(e.kind==="early"){
        if(early<minimum&&early+qty>=minimum)feed.push({kind:"goal",at:e.at})
        early+=qty
      }else later+=amount
    }
    people.set(address,row)
  }
  if(feed.some(e=>e.kind==="failed"))fees=0n
  return {people:[...people.values()].filter(r=>r.copies),feed:feed.reverse(),sales,returns,later,fees}
}
