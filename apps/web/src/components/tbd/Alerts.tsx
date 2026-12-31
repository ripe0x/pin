"use client"

import {useEffect,useState} from "react"
import s from "./journey.module.css"

export function Alerts({project,demo}:{project:string;demo?:boolean}){
  const [status,set]=useState("")
  const key="tbd:alerts:"+project.toLowerCase()
  useEffect(()=>{if(demo&&sessionStorage.getItem(key))set("on")},[demo,key])
  if(!demo&&process.env.NEXT_PUBLIC_TBD_ALERTS!=="1")return null
  if(demo)return <div className={s.links}><button onClick={()=>{
    if(status){sessionStorage.removeItem(key);set("")}
    else {sessionStorage.setItem(key,"1");set("on")}
  }}>{status?"Stop simulated alerts":"Get campaign alerts"}</button>{status&&<span>See alerts in Collected.</span>}</div>
  return <details><summary>Get campaign emails</summary>
    <form onSubmit={async e=>{
      e.preventDefault()
      const form=new FormData(e.currentTarget)
      set("Sending…")
      const r=await fetch("/tbd/alerts",{method:"POST",headers:{"x-tbd":"1"},body:form}).catch(()=>null)
      set(r?.ok?"Check your email to confirm.":"Couldn’t request alerts.")
    }}><p>Funding, artist updates, new artwork, and refund deadlines.</p>
      <input name="email" type="email" required placeholder="Email address" aria-label="Email address" maxLength={254}/>
      <input type="hidden" name="project" value={project.toLowerCase()}/><input type="hidden" name="action" value="subscribe"/>
      <button className={s.jump} disabled={status==="Sending…"}>Subscribe</button><p role="status">{status}</p>
    </form></details>
}
