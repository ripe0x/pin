"use client"

import { useEffect, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useAccount, usePublicClient, useSendTransaction, useSwitchChain } from "wagmi"
import { useConnectModal } from "@rainbow-me/rainbowkit"
import { isAddressEqual, parseEventLogs, zeroAddress, type Address, type Hash } from "viem"
import { sepolia } from "viem/chains"
import { calculate, eth } from "@/lib/tbd-draft"
import { collectorAbi, offer, readCampaign, transaction, type Action, type Campaign } from "@/lib/tbd-collector"
import { readProject, type Project } from "@/lib/tbd-artist"
import { ArtistLive } from "./ArtistLive"
import { CampaignPage, compact, type Note } from "./CampaignPage"
import styles from "./tbd.module.css"
import gallery from "../discovery/pages.module.css"

type Choice = { action: Action; id: bigint }
type Holding = { id: bigint; amount: bigint }
type History = { claimed?: string; ids: string[]; notes: Note[] }

export function Purchase({ campaign: c, holdings, choose, submit, choice, disabled, limited, busy, walletStep }: {
  campaign: Campaign; holdings: Holding[]; choose: (choice: Choice | null) => void
  submit: () => void; choice: Choice | null; disabled?: boolean; limited?: boolean; busy?: string; walletStep?: string
}) {
  const current = offer(c.fields, c.sale)
  const failed = c.sale.phase === "failed"
  const action = choice?.action
  const returning = action === "exit" || action === "refund"
  const selected = holdings.find(h => h.id === choice?.id)
  const { locked } = calculate(c.fields)
  return <>
    {holdings.map(h => <div className={styles.receipt} key={String(h.id)}>
      <b>You own #{String(h.id)}</b>
      {h.amount > 0n && <>
        <p>Refundable now · {compact(h.amount)}</p>
        {!choice && <button disabled={disabled} onClick={() => choose({ action: failed ? "refund" : "exit", id: h.id })}>Return token</button>}
      </>}
    </div>)}
    {choice ? <div className={styles.confirmBox}>
      <b>{returning ? "Return #" + choice.id + "?" : action === "finalize" ? "Settle this sale?" : "Collect one copy"}</b>
      {returning ? <p>This permanently burns #{String(choice.id)}. {failed ? "You’ll recover the full price." :
        "The refund decreases until confirmation. You give up the artwork and all rights attached to this token."}</p>
        : action === "finalize" ? <p>Anyone can settle the sale. This opens refunds if the goal was missed or starts artist payouts if it was reached.</p>
        : <>
          <p>{action === "mintPublic" ? "Public copies are nonrefundable." : action === "remint" ?
            "This copy joins an existing payout schedule. Only " + compact(c.sale.refund) + " is currently refundable." :
            "If funding succeeds, the refundable amount starts at " + eth(locked) + " and decreases over " + c.fields.stream + " days."}</p>
          {!c.artwork && !c.animation && <p>Delivery depends on the artist. Refunds can end before the work arrives, including three days after the artist marks it complete.</p>}
        </>}
      <p>Sepolia test network · Gas applies</p>
      <div className={styles.confirm}>
        <button disabled={!!busy} onClick={() => choose(null)}>Cancel</button>
        <button className={gallery.prime} disabled={!!busy || disabled || (returning && !selected?.amount)} onClick={submit}>
          {busy || walletStep || (returning ? "Burn and return" : action === "finalize" ? "Settle sale" : "Confirm in wallet")}
          {!busy && !walletStep && action !== "finalize" && <span>{returning ? compact(selected?.amount ?? 0n) : current && eth(current.price)}</span>}
        </button>
      </div>
    </div> : current ?
      <button className={gallery.prime} disabled={disabled || limited} onClick={() => choose({ action: current.method, id: 0n })}>
        <span>{limited ? "Wallet limit reached" : current.label}</span><span>{eth(current.price)}</span>
      </button> : c.sale.phase === "closed" ?
      <button className={gallery.prime} disabled={disabled} onClick={() => choose({ action: "finalize", id: 0n })}>Settle sale</button> : null}
  </>
}

function Share() {
  const [label, setLabel] = useState("Share")
  return <button onClick={async () => {
    try {
      const url = location.origin + location.pathname
      if (navigator.share) await navigator.share({ url, title: document.title })
      else {
        await navigator.clipboard.writeText(url)
        setLabel("Link copied")
        setTimeout(() => setLabel("Share"), 2500)
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setLabel("Copy the URL above")
    }
  }}>{label}</button>
}

export function Collector({ initial, artist }: { initial: Project; artist: string }) {
  const { address } = useAccount()
  return <Connected key={initial.project + address} initial={initial} artist={artist} account={address} />
}

function Connected({ initial, artist, account }: { initial: Project; artist: string; account?: Address }) {
  const { project } = initial
  const { chainId } = useAccount()
  const client = usePublicClient({ chainId: sepolia.id })
  const { openConnectModal } = useConnectModal()
  const { switchChainAsync } = useSwitchChain()
  const { sendTransactionAsync } = useSendTransaction()
  const [review, setReview] = useState<{ choice: Choice; snapshot: Campaign } | null>(null)
  const [manual, setManual] = useState("")
  const [known, setKnown] = useState<string[]>([])
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const [hash, setHash] = useState<Hash>()
  const [success, setSuccess] = useState("")
  const [pending, setPending] = useState(false)
  const lock = useRef(false)
  const chain = useQuery({
    queryKey: ["tbd-sale", project], queryFn: () => readProject(client!, project),
    initialData: initial, enabled: !!client, refetchInterval: 15000, staleTime: 0, retry: 1,
  })
  const c = chain.data
  const choice = review?.choice ?? null
  function choose(next: Choice | null) {
    setError("")
    setReview(next ? { choice: next, snapshot: c } : null)
  }
  const history = useQuery<History>({
    queryKey: ["tbd-history", project, account],
    queryFn: async () => {
      const result = await fetch("/tbd/" + project + "/history" + (account ? "?holder=" + account : ""))
      if (!result.ok) throw Error("History unavailable")
      return result.json()
    }, refetchInterval: 60000, retry: 1,
  })
  const ids = [...new Set([...known, ...(history.data?.ids ?? [])])]
  const token = { address: project, abi: collectorAbi } as const
  const wallet = useQuery({
    queryKey: ["tbd-copies", project, account, ids], enabled: !!account && !!client,
    refetchInterval: 15000, retry: 1,
    queryFn: async () => {
      if (!client || !account) throw Error()
      const [balance, minted] = await Promise.all([
        client.readContract({ ...token, functionName: "balanceOf", args: [account] }),
        client.readContract({ ...token, functionName: "mintedBy", args: [account] }),
      ])
      const holdings: Holding[] = []
      if (balance && ids.length) {
        const blockNumber = await client.getBlockNumber()
        const [copies, values] = await Promise.all([
          client.multicall({ blockNumber, contracts: ids.map(id =>
            ({ ...token, functionName: "ownerOf" as const, args: [BigInt(id)] as const })) }),
          client.multicall({ blockNumber, contracts: ids.map(id =>
            ({ ...token, functionName: "valueOf" as const, args: [BigInt(id)] as const })) }),
        ])
        for (const [index, result] of copies.entries()) {
          if (result.status !== "success" || !isAddressEqual(result.result, account)) continue
          const value = values[index]
          if (value.status !== "success") throw Error("Refund value unavailable")
          holdings.push({ id: BigInt(ids[index]), amount: value.result })
        }
      }
      return { balance, minted, holdings }
    },
  })
  const owned = wallet.data?.holdings ?? []
  const limited = !!Number(c.fields.wallet) && (wallet.data?.minted ?? 0n) >= BigInt(c.fields.wallet)
  const stale = chain.isError || !client || !chain.isFetchedAfterMount
  const pendingKey = "tbd:collector:" + project + ":" + account

  useEffect(() => {
    if (!review || pending || busy) return
    const old = review.snapshot.sale
    if (old.phase !== c.sale.phase || old.publicOpen !== c.sale.publicOpen ||
      old.publicPrice !== c.sale.publicPrice || old.streamEnd !== c.sale.streamEnd ||
      offer(c.fields, old)?.method !== offer(c.fields, c.sale)?.method) {
      setReview(null)
      setError("The sale changed. Review the current terms.")
    }
  }, [review, c, pending, busy])

  async function wait(tx: Hash) {
    if (!client) return
    setHash(tx)
    setPending(true)
    setBusy("Confirming…")
    const receipt = await client.waitForTransactionReceipt({ hash: tx, timeout: 90000 })
    setPending(false)
    try { localStorage.removeItem(pendingKey) } catch {}
    if (receipt.status !== "success") return setError("Transaction reverted. No purchase or return was made.")
    const transfers = parseEventLogs({ abi: collectorAbi, eventName: "Transfer",
      logs: receipt.logs.filter(log => isAddressEqual(log.address, project)) })
    const added = transfers.filter(log => account && isAddressEqual(log.args.from, zeroAddress) && isAddressEqual(log.args.to, account))
    if (added.length) {
      const minted = added.map(log => String(log.args.tokenId))
      setKnown(prev => [...minted, ...prev])
      try { localStorage.setItem(pendingKey + ":recent", minted[0]) } catch {}
    }
    const burned = transfers.find(log => isAddressEqual(log.args.to, zeroAddress))
    setSuccess(added.length ? "Collected #" + added[0].args.tokenId : burned ? "Returned #" + burned.args.tokenId : "Transaction confirmed")
    choose(null)
    await Promise.all([chain.refetch(), wallet.refetch()])
  }

  async function submit(recover?: Hash) {
    if (!client || lock.current) return
    if (!account) return openConnectModal?.()
    lock.current = true
    setError("")
    let tx = recover
    try {
      if (recover) return await wait(recover)
      if (!choice || pending) return
      if (chainId !== sepolia.id) {
        setBusy("Switching network…")
        await switchChainAsync({ chainId: sepolia.id })
        return
      }
      setSuccess("")
      setHash(undefined)
      setBusy("Checking terms…")
      const fresh = await readCampaign(client, project)
      const request = transaction(fresh, choice.action, choice.id)
      const shown = transaction(review!.snapshot, choice.action, choice.id)
      if (request.value !== shown.value || fresh.sale.streamEnd !== review!.snapshot.sale.streamEnd ||
          fresh.address !== review!.snapshot.address || fresh.artwork !== review!.snapshot.artwork || fresh.animation !== review!.snapshot.animation ||
          fresh.fields.description !== review!.snapshot.fields.description || fresh.pending !== review!.snapshot.pending) {
        throw Error("Terms changed")
      }
      if (choice.action === "exit" || choice.action === "refund") {
        const owner = await client.readContract({ ...token, functionName: "ownerOf", args: [choice.id] })
        if (!isAddressEqual(owner, account)) throw Error("Ownership changed")
      }
      const args = { ...request, account, chainId: sepolia.id }
      await client.estimateGas(args)
      setBusy("Check your wallet…")
      tx = await sendTransactionAsync(args)
      try { localStorage.setItem(pendingKey, tx) } catch {}
      await wait(tx)
    } catch (e) {
      setError(tx ? "Confirmation pending. Check the transaction before trying again."
        : /reject|denied/i.test(String(e)) ? "Wallet request cancelled." : "Couldn’t confirm this action. Check the current terms and your balance.")
      if (!tx) { setReview(null); void chain.refetch() }
    } finally {
      lock.current = false
      setBusy("")
    }
  }

  useEffect(() => {
    if (!client || !account) return
    try {
      const recent = localStorage.getItem(pendingKey + ":recent")
      if (recent && /^[1-9]\d{0,76}$/.test(recent)) setKnown(prev => [...prev, recent])
      const stored = localStorage.getItem(pendingKey)
      if (stored && /^0x[a-f0-9]{64}$/i.test(stored)) void submit(stored as Hash)
    } catch {}
  }, [pendingKey, client, account])

  const [viewing, view] = useState(false)
  const manages = account && !isAddressEqual(account, zeroAddress) && isAddressEqual(account,c.address)
  const invited = account && !isAddressEqual(account,zeroAddress) && isAddressEqual(account,c.management.pendingArtist)
  if (account && (manages || invited) && !viewing) return <ArtistLive campaign={c} account={account}
    artist={c.address === initial.address ? artist : c.address} incoming={!manages} history={history.data}
    stale={chain.isError} refresh={async () => { await Promise.all([chain.refetch(),history.refetch()]) }}
    onView={() => view(true)} />
  return <CampaignPage fields={c.fields} artist={c.address === initial.address ? artist : c.address} address={c.address}
    description={c.fields.description} image={c.artwork || (!c.animation ? c.pending : "")} animation={c.animation}
    published={!!(c.artwork || c.animation)} live={c.sale} project={project} notes={history.data?.notes} share={manages || invited ? <button onClick={() => view(false)}>{invited ? "Review transfer" : "Manage campaign"}</button> : <Share />}
    backing={<>
      <Purchase campaign={c} holdings={owned} choice={choice} choose={choose} limited={limited}
        walletStep={!account ? "Connect wallet" : chainId !== sepolia.id ? "Switch to Sepolia" : undefined}
        disabled={stale || pending || (!!account && (wallet.isError || wallet.isLoading))} busy={busy} submit={() => submit()} />
      {wallet.data && wallet.data.balance > BigInt(owned.length) && <form className={styles.receipt} onSubmit={e => {
        e.preventDefault()
        if (/^[1-9]\d{0,76}$/.test(manual)) setKnown(prev => [manual, ...prev])
      }}>
        <p>You own {String(wallet.data.balance)}. Enter a missing token number to check it now.</p>
        <input value={manual} inputMode="numeric" pattern="[1-9][0-9]{0,76}" aria-label="Token number" onChange={e => setManual(e.target.value)} required />
        <button>Check token</button>
        {known.includes(manual) && !wallet.isFetching && !owned.some(h => String(h.id) === manual) && <p>Ownership couldn’t be verified.</p>}
      </form>}
      {hash && <div className={styles.receipt}><p role="status">{success}</p><a target="_blank" rel="noreferrer" href={"https://sepolia.etherscan.io/tx/" + hash}>View transaction ↗</a>
        {pending && !busy && <button onClick={() => submit(hash)}>Check confirmation</button>}</div>}
      {(chain.isError || !client) && <p role="alert">{client ? "Live details unavailable. Retrying…" : "Collecting requires the Sepolia build."}</p>}
      {wallet.isError && <p role="alert">Couldn’t check your copies.</p>}
      {error && <p role="alert">{error}</p>}
    </>} />
}
