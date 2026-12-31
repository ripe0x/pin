"use client"

import { useEffect, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useAccount, useConfig, usePublicClient, useSendTransaction, useSwitchChain } from "wagmi"
import { useConnectModal } from "@rainbow-me/rainbowkit"
import { sepolia } from "viem/chains"
import { campaignKey, factory, campaignStep, type CampaignProgress } from "@/lib/tbd-campaign"
import { draftKey, calculate, type Fields } from "@/lib/tbd-draft"
import styles from "./tbd.module.css"

const labels = {
  create: "Create campaign",
  details: "Save campaign details",
  activate: "Start sale",
}

export function CampaignLaunch({ fields, artist, back, resolvingName }: { resolvingName: boolean; fields: Fields; artist: string; back: () => void }) {
  const { address, chainId } = useAccount()
  const enabled = useConfig().chains.some(chain => chain.id === sepolia.id)
  const client = usePublicClient({ chainId: sepolia.id })
  const { openConnectModal } = useConnectModal()
  const { switchChainAsync } = useSwitchChain()
  const { sendTransactionAsync } = useSendTransaction()
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const lock = useRef(false)
  const invalid = !fields.title.trim() || Object.keys(calculate(fields).errors).length > 0
  const key = address && !invalid ? campaignKey(fields, address) : ""
  const recovery = "tbd:resume:"+factory+":"+address?.toLowerCase()+":"+fields.mountSeed
  const load = (): CampaignProgress => {
    const previous=localStorage.getItem(recovery)
    if(previous&&previous!==key&&localStorage.getItem(previous))throw Error("Unfinished campaign")
    return JSON.parse(localStorage.getItem(key) || "{}")
  }
  const save = (progress: CampaignProgress) => {
    if(progress.creation||progress.pending){
      localStorage.setItem(key,JSON.stringify(progress))
      localStorage.setItem(recovery,key)
    }else{
      localStorage.removeItem(key)
      localStorage.removeItem(recovery)
    }
  }
  const check = async () => {
    if (!client || !enabled) throw Error("Sepolia unavailable")
    const progress = key ? load() : {}
    if (progress.pending) {
      const receipt = await client.waitForTransactionReceipt({ hash: progress.pending, timeout: 60000 })
      if (receipt.status === "success" && !progress.creation) progress.creation = receipt.transactionHash
      delete progress.pending
      save(progress)
      if (receipt.status !== "success") setError("The transaction reverted. You can try again.")
    }
    return campaignStep(client, fields, artist, address, progress)
  }
  const state = useQuery({
    queryKey: ["tbd-launch", key, artist, fields.description],
    queryFn: check, enabled: enabled && !!client && !invalid && !resolvingName, retry: false,
    staleTime: 0, refetchInterval: busy ? false : 30000,
  })
  const step = state.data
  useEffect(() => {
    if (!address || !step || !("project" in step) || !step.project) return
    try { localStorage.setItem("tbd:recent:" + address.toLowerCase(), step.project) } catch {}
    if (step.stage !== "activated") return
    try {
      const draft=draftKey(address)
      if(JSON.stringify(JSON.parse(localStorage.getItem(draft)||"{}").fields)===JSON.stringify(fields))localStorage.removeItem(draft)
      sessionStorage.setItem("tbd:live",step.project.toLowerCase())
      localStorage.removeItem(key)
      localStorage.removeItem(recovery)
    }catch{}
    window.location.replace("/tbd/" + step.project.toLowerCase())
  }, [step, address])

  async function proceed() {
    if (resolvingName || lock.current || !client || !step) return
    if (!address) return openConnectModal?.()
    lock.current = true
    setError("")
    let hash
    try {
      if (chainId !== sepolia.id) {
        setBusy("Switching network…")
        await switchChainAsync({ chainId: sepolia.id })
        return
      }
      setBusy("Checking campaign…")
      const next = await check()
      if (!("data" in next) || !("data" in step) || next.data !== step.data || next.to !== step.to) {
        await state.refetch()
        return
      }
      const progress = load()
      save(progress)
      const request = { account: address, to: next.to, data: next.data, chainId: sepolia.id }
      await client.estimateGas(request)
      setBusy("Confirm in wallet…")
      hash = await sendTransactionAsync(request)
      save({ ...progress, pending: hash })
      setBusy("Confirming on Sepolia…")
      await state.refetch()
    } catch (e) {
      setError(hash ? "Keep this transaction hash to recover your campaign: " + hash
        : /reject|denied/i.test(String(e)) ? "Wallet request cancelled."
        : "Couldn’t complete this step. Check your wallet and Sepolia connection.")
    } finally {
      lock.current = false
      setBusy("")
    }
  }
  const wrongChain = address && chainId !== sepolia.id
  const ready = step?.stage === "create" || step?.stage === "details" || step?.stage === "activate"
  const message = !enabled ? "Campaign creation is available only in the Sepolia build."
    : invalid ? "Return to editing to check the project title and sale terms."
    : resolvingName ? "Checking artist name…"
    : state.error?.message==="Unfinished campaign" ? "This layout belongs to an unfinished campaign. Resume it in Studio or choose a new layout for a separate campaign."
    : state.isError ? "Couldn’t verify the campaign on Sepolia."
    : !step ? "Checking Sepolia…"
    : step.stage === "paused" ? "Campaign creation is paused on Sepolia."
    : step.stage === "changed" ? "The Sepolia factory settings changed. Creation is unavailable."
    : step.stage === "connect" ? "Connect your wallet to create this campaign on Sepolia."
    : step.stage === "create" ? "Create the contract, save details, then start the sale. Each step requires a wallet confirmation."
    : step.stage === "details" ? "Campaign created. Save the description and token layout on Sepolia."
    : step.stage === "activate" ? "Start the sale now on Sepolia. Payouts go to " + address + "."
    : "Campaign activated on Sepolia."
  return <section aria-label="Campaign creation" className={styles.launch}>
    <button type="button" className={styles.back} disabled={!!busy||state.isFetching||!!(step&&"project" in step)} onClick={back}>← Back to editing</button>
    <div>
      <p role="status">{step?.stage==="details"?"2 of 3 · ":step?.stage==="activate"?"3 of 3 · ":step?.stage==="create"?"1 of 3 · ":""}{message}</p>
      {address&&state.isError&&<a href={"/studio/"+address.toLowerCase()+"/tbd"}>Open Studio ↗</a>}
      {step?.stage === "activated" && <a href={`/tbd/${step.project}`}>View campaign ↗</a>}{" "}
      {step && "project" in step && <a href={"https://sepolia.etherscan.io/address/" + step.project}>View contract ↗</a>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
    </div>
    {state.isError ? <button disabled={state.isFetching} onClick={() => state.refetch()}>Retry</button>
      : step?.stage !== "activated" && <button type="button" className={styles.primary}
        disabled={!!busy || resolvingName || invalid || (!ready && step?.stage !== "connect")} onClick={proceed}>
        {busy || (ready && wrongChain ? "Switch to Sepolia" : ready ? labels[step.stage] : step?.stage === "connect" ? "Connect wallet" : "Create campaign")}
      </button>}
  </section>
}
