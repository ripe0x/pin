"use client"

import { useState, useEffect, useRef } from "react"
import { useSignMessage, useAccount, usePublicClient, useSendTransaction, useSwitchChain } from "wagmi"
import { sepolia } from "viem/chains"
import { isAddressEqual, parseEventLogs, type Address, type Hash } from "viem"
import type { Ledger } from "@/lib/tbd-activity"
import { imageChallenge } from "@/lib/tbd-media"
import { rendererImplementation } from "@/lib/tbd-campaign"
import { artistAbi, artistRequest, readProject, type Project, type Change } from "@/lib/tbd-artist"
import type { Note } from "./CampaignPage"
import { ArtistCampaign } from "./ArtistCampaign"
import s from "./artist.module.css"

export function ArtistLive({campaign:c, account, incoming, artist, history, stale, refresh, onView}: {
  campaign:Project; account:Address; incoming:boolean; artist:string; history?:{ledger?:Ledger;notes:Note[];claimed?:string}
  stale:boolean; refresh:()=>Promise<void>; onView:()=>void
}) {
  const {signMessageAsync}=useSignMessage()
  const { chainId } = useAccount()
  const client = usePublicClient({chainId:sepolia.id})
  const { sendTransactionAsync } = useSendTransaction()
  const { switchChainAsync } = useSwitchChain()
  const key = "tbd:artist:" + c.project + ":" + account
  const [hash,setHash] = useState<Hash>()
  const [message,setMessage] = useState("")
  const [checking,setChecking] = useState(false)
  const [notes,setNotes] = useState<Note[]>([])
  const sending = useRef(false)
  useEffect(() => {
    try { setHash(localStorage.getItem(key) as Hash || undefined) } catch {}
  }, [key])

  async function confirm(tx: Hash) {
    if (!client) throw Error("Sepolia unavailable.")
    setChecking(true)
    try {
      const receipt = await client.waitForTransactionReceipt({ hash: tx, timeout: 90000 })
      setHash(undefined)
      try { localStorage.removeItem(key) } catch {}
      if (receipt.status !== "success" || receipt.transactionHash !== tx) {
        await refresh()
        throw Error("Transaction failed or was replaced. Check the current state before retrying.")
      }
      const events = parseEventLogs({abi:artistAbi,logs:receipt.logs,eventName:"Note"})
      const added = events.filter(e=>isAddressEqual(e.address,c.project)).map(({args}) => ({
        id:String(args.index), text:args.text, media:args.mediaURI, date:"Just now",
      }))
      if (added.length) setNotes(prev=>[...added,...prev])
      setMessage("Confirmed. History may take a moment to update.")
      await refresh()
    } finally { setChecking(false) }
  }

  async function execute(change: Change) {
    if (!client || sending.current || hash || chainId !== sepolia.id) throw Error("Check your connection.")
    sending.current = true
    setMessage("")
    try {
      const request = artistRequest(c,account,change)
      const fresh = await readProject(client,c.project)
      const updated = artistRequest(fresh,account,change)
      const a = c.management, b = fresh.management
      if (request.data !== updated.data || request.to !== updated.to || a.payout !== b.payout ||
        a.pendingArtist !== b.pendingArtist || a.renderer !== b.renderer || c.artwork !== fresh.artwork ||
        c.animation !== fresh.animation || c.fields.description !== fresh.fields.description ||
        c.sale.streamEnd !== fresh.sale.streamEnd || c.sale.publicPrice !== fresh.sale.publicPrice ||
        (change.kind === "finalize" && c.sale.sold !== fresh.sale.sold)) {
        await refresh()
        throw Error("Campaign changed. Review the details and try again.")
      }
      if (["setProject","setArtwork","lockArtwork","freezeRenderer"].includes(change.kind)) {
        const code = await client.getCode({address:b.renderer})
        const expected = "0x363d3d373d3d3d363d73" + rendererImplementation.slice(2).toLowerCase() + "5af43d82803e903d91602b57fd5bf3"
        if (code?.toLowerCase() !== expected) throw Error("This campaign uses a custom renderer. Manage its artwork directly.")
      }
      const args = {...request, account, chainId:sepolia.id}
      await client.estimateGas(args)
      const tx = await sendTransactionAsync(args)
      setHash(tx)
      try { localStorage.setItem(key,tx) } catch {}
      await confirm(tx)
    } catch (e) {
      if (e instanceof Error && e.message.length < 130) throw e
      throw Error("Couldn’t confirm. Check your wallet and the campaign before retrying.")
    } finally { sending.current = false }
  }
  const wrong = chainId !== sepolia.id
  const indexed = history?.notes ?? []
  async function uploadFile(file:File) {
    const time=Date.now()
    const signature=await signMessageAsync({account,message:await imageChallenge(c.project,file,time)})
    const data=new FormData()
    data.set("signature",signature);data.set("file",file);data.set("time",String(time))
    const result=await fetch("/tbd/"+c.project+"/media",{method:"POST",body:data})
    if(!result.ok)throw Error("Upload unavailable")
    return "ipfs://"+(await result.json()).cid
  }
  return <ArtistCampaign campaign={c} ledger={history?.ledger} uploadFile={uploadFile} artist={artist} incoming={incoming} onChange={execute} onView={onView}
    notes={[...notes.filter(n=>!indexed.some(i=>i.id===n.id)),...indexed]} studio={'/studio/'+account.toLowerCase()+'/tbd'}
    claimed={history?.claimed ? BigInt(history.claimed) : undefined} disabled={!client || stale || wrong || !!hash}
    notice={<>
      {(!client || stale) ? <p>Live campaign unavailable. Retrying…</p> : wrong &&
        <button className={s.link} onClick={()=>switchChainAsync({chainId:sepolia.id}).catch(()=>setMessage("Switch to Sepolia to continue."))}>Switch to Sepolia</button>}
      {hash && <p><a href={"https://sepolia.etherscan.io/tx/"+hash} target="_blank" rel="noreferrer">View transaction ↗</a>{" "}
        {!checking && <button className={s.link} onClick={()=>confirm(hash).then(()=>location.reload()).catch(()=>setMessage("Check the transaction status."))}>Check confirmation</button>}</p>}
      {message && <p role="status">{message}</p>}
    </>}/>
}
