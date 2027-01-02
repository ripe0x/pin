import { period } from "@/lib/tbd-time"
import { calculate,eth,type Fields } from "@/lib/tbd-draft"
import s from "./journey.module.css"

export function Review({fields:d}:{fields:Fields}){
  const {total,unit,floor}=calculate(d)
  const terms=[
    ["Funding goal",eth(total)],["Minimum",d.minimum+" copies"],["Early price",eth(unit)],["Sale length",period(d.duration)],
    ["Advance",d.advance+"%"],["Release period",period(d.stream)],["Early limit",+d.limit?d.limit:"Unlimited"],
    ["Reserved",d.reserve||"0"],["Later price floor",eth(floor)],["Wallet limit",+d.wallet?d.wallet:"None"],
    ["Royalty",(d.royalty||"0")+"%"],["PND fee","3%"],
  ]
  return <section className={s.review}><h2>Review campaign</h2>
    <dl>{terms.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <p>The title and these terms are fixed when you create the contract. You can edit the description later.</p>
  </section>
}
