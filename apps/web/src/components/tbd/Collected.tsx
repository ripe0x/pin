"use client"
import {rehearsal} from "@/lib/tbd-time"
import {useEffect,useState} from "react"
import {useAccount,usePublicClient} from "wagmi"
import {sepolia} from "viem/chains"
import {isAddress,type Address} from "viem"
import {useQuery,useQueries} from "@tanstack/react-query"
import {WalletButton} from "@/components/WalletButton"
import {campaignStatus,readProject,type Project} from "@/lib/tbd-artist"
import {collectorAbi,mediaUrl} from "@/lib/tbd-collector"
import s from "./journey.module.css"
import a from "./artist.module.css"

type Item={c:Project;copies:number;latest?:number;name?:string}
export function Library({rows,demo,message}:{rows:Item[];demo?:boolean;message?:string}){
  const [seen,set]=useState<Record<string,number>>({})
  useEffect(()=>{try{set(Object.fromEntries(rows.map(({c})=>[c.project,Number(localStorage.getItem("tbd:seen:"+c.project.toLowerCase()))])))}catch{}},[rows.map(r=>r.c.project).join(",")])
  return <div className={s.library}><h1>Collected</h1>
    {rows.map(({c,copies,latest,name})=>{
      const r=c.sale,failed=r.phase==="failed",end=r.phase==="open"?r.end:r.streamEnd
      const alert=failed?"Claim refund":r.phase==="closed"?(r.sold<BigInt(c.fields.minimum)?"Enable refunds":"Finalize funding"):
        r.phase==="streaming"&&end-r.now<=(r.grace??259200)?"Check refund deadline":latest&&latest>seen[c.project]?"New activity":""
      return <a key={c.project} className={a.row} href={"/tbd/"+c.project.toLowerCase()+(demo?"/?view=collector":"")}>
        <div><img src={mediaUrl(c.artwork||c.pending,true)} alt=""/><span>{c.fields.title}<small>{name||c.address.slice(0,6)+"…"+c.address.slice(-4)}</small></span></div>
        <span>{copies} {copies===1?"copy":"copies"}</span><span>{campaignStatus(c)}{end>r.now&&<small>{r.phase==="open"?"Sale":"Early returns"} close {new Date(end*1000).toLocaleString()}</small>}</span>
        <span>{alert} ↗</span></a>
    })}
    {message&&<p role="status">{message}</p>}
    {!message&&!rows.length&&<p>No copies in this wallet.</p>}
  </div>
}
export function Collected(){
  const {address}=useAccount()
  const client=usePublicClient({chainId:sepolia.id})
  const query=useQuery({queryKey:["tbd-library",address],enabled:!!address,refetchInterval:rehearsal?8000:30000,queryFn:async()=>{
    const projects=new Map<Address,number>()
    try{const prefix="tbd:owned:"+address?.toLowerCase()+":"
      for(const k of Object.keys(localStorage))if(k.startsWith(prefix)&&isAddress(k.slice(prefix.length)))projects.set(k.slice(prefix.length) as Address,0)
    }catch{}
    const res=await fetch("/tbd/collected/list?holder="+address).catch(()=>null)
    if(res?.ok)for(const r of await res.json())projects.set(r.project,r.latest)
    return {projects:[...projects],error:!res?.ok}
  }})
  const results=useQueries({queries:(query.data?.projects||[]).map(([project,latest])=>({
    queryKey:["tbd-owned",project,address,latest],enabled:!!client&&!!address,refetchInterval:rehearsal?8000:30000,
    queryFn:async()=>{
      const [c,n]=await Promise.all([readProject(client!,project),client!.readContract({address:project,abi:collectorAbi,functionName:"balanceOf",args:[address!]})])
      return {c,copies:Number(n),latest}
    }
  }))})
  if(!address)return <div className={s.library}><h1>Collected</h1><WalletButton className="pnd-wallet"/></div>
  return <Library rows={results.flatMap(r=>r.data?.copies?[r.data]:[])} message={!client?"Requires Sepolia.":query.isLoading||results.some(r=>r.isLoading)?"Checking copies…":query.isError||query.data?.error||results.some(r=>r.isError)?"Some copies couldn’t be checked.":undefined}/>
}
