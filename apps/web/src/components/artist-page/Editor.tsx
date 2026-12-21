"use client"

import { useEffect, useState } from "react"
import { useSignMessage, useAccount } from "wagmi"
import { type Address } from "viem"
import { useRouter } from "next/navigation"
import {
  emptyPage,
  issue,
  limit,
  readDraft,
  selected,
  selectionFor,
  type ArtistPage,
  type PageWork,
} from "@/lib/artist-page"
import { pageMessage, type PageChange } from "@/lib/artist-page-signature"
import { Icon, Panel } from "./PageChrome"
import { Folio, Still } from "./Folio"

const titles = {
  select: "Select works",
  edit: "Edit note",
  reset: "Discard changes?",
  remove: "Remove page edits?",
  publish: "Publish on PND?",
  replace: "Open draft?",
}
const tabs = ["Works", "About", "Links"] as const
type Action = keyof typeof titles
type Props = {
  page: ArtistPage
  hasMore?: boolean
  enabled?: boolean
  artistName: string
  recover?: boolean
  revision?: number
  published?: boolean
  incomplete?: boolean
}


// Read old local drafts only on the recovery URL. No upload or publish path.
export function LocalDraftRecovery() {
  const [wallet, setWallet] = useState("")
  const [draft, setDraft] = useState<ArtistPage>()
  const [links, setLinks] = useState<[string, string][]>([])
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("pnd.saved-artists") || "{}")
      setLinks(Object.entries<string>(saved).filter(([id, name]) =>
        /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(id) && typeof name === "string"))
    } catch { /* Storage may be disabled. */ }
  }, [])
  const [error, warn] = useState("")
  return (
    <>
      <div className="pnd-records">
        <h1 className="text-2xl">Recover a local draft</h1>
        <p className="my-4">Open a previous artist-page.json on this device. This preview does not upload or publish your work.</p>
        <input type="file" accept=".json" aria-label="Open local draft" onChange={async (e) => {
          const file = e.target.files?.[0]
          if (!file) return
          e.target.value = ""
          setWallet("")
          setDraft(undefined)
          warn("")
          try {
            if (file.size > 35_000_000) throw Error()
            const text = await file.text()
            const data = JSON.parse(text)
            if (data?.kind === "pnd-artist-page" && typeof data.address === "string" && /^0x[a-f0-9]{40}$/i.test(data.address)) {
              setWallet(data.address.toLowerCase())
            } else {
              setDraft(readDraft(text, emptyPage()))
            }
          } catch {
            warn("Choose a PND draft under 35 MB.")
          }
        }} />
        {error && <p role="alert">{error}</p>}
      </div>
      {wallet && (
        <p className="pnd-records">
          <a className="underline" href={`/studio/page-editor?artist=${wallet}&recover=1`}>Open the original artist’s editor</a> and choose this file again.
        </p>
      )}
      {draft && <Folio page={draft} preview />}
      {links.length > 0 && (
        <div className="pnd-records">
          <h2 className="text-xl">Previously saved on this device</h2>
          {links.map(([id, name]) => <a key={id} className="block underline py-2" href={`/artist/${id}`}>{name}</a>)}
        </div>
      )}
    </>
  )
}

export function Editor({
  page: initial,
  enabled = false,
  artistName,
  recover = false,
  hasMore = false,
  published = false,
  revision = 0,
  incomplete = false,
}: Props) {
  const [page, set] = useState(initial)
  const [saved, remember] = useState(initial)
  const [version, increment] = useState(revision)
  const [live, publishedNow] = useState(published)
  const [missing, unresolved] = useState(incomplete)
  const [tab, switchTab] = useState<(typeof tabs)[number]>("Works")
  const [modal, open] = useState<Action | null>(null)
  const [work, edit] = useState<PageWork>()
  const [status, tell] = useState("")
  const [error, warn] = useState("")
  const [busy, wait] = useState(false)
  const [cursor, next] = useState(hasMore ? 1 : 0)
  const [pending, replace] = useState<ArtistPage>()
  const [dirty, touch] = useState(false)
  const [dragging, drag] = useState("")
  const { address } = useAccount()
  const { signMessageAsync } = useSignMessage()
  const router = useRouter()
  const visible = selected(page)

  useEffect(() => {
    if (!dirty) return
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    // Next links can leave the editor without a browser unload.
    function leave(event: MouseEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return
      const link = (event.target as Element)?.closest<HTMLAnchorElement>("a[href]")
      if (
        !link ||
        link.target ||
        link.download ||
        link.origin !== location.origin ||
        link.href === location.href
      )
        return
      if (!window.confirm("Leave the editor? Unsaved changes will be lost.")) {
        event.preventDefault()
        event.stopPropagation()
      } else window.removeEventListener("beforeunload", guard)
    }
    window.addEventListener("beforeunload", guard)
    document.addEventListener("click", leave, true)
    return () => {
      window.removeEventListener("beforeunload", guard)
      document.removeEventListener("click", leave, true)
    }
  }, [dirty])

  function show(action: Action | null) {
    warn("")
    tell("")
    open(action)
  }
  function change(patch: Partial<ArtistPage>) {
    set((p) => ({ ...p, ...patch }))
    touch(true)
    warn("")
    tell("")
  }
  async function run(fn: () => Promise<void>) {
    wait(true)
    warn("")
    tell("")
    try {
      await fn()
    } catch (e) {
      warn(e instanceof Error ? e.message : "Could not complete this action.")
    } finally {
      wait(false)
    }
  }
  function confirmPublish() {
    const message = issue(page)
    if (!message) return show("publish")
    open(null)
    switchTab(!page.name.trim() ? "About" : !visible.length ? "Works" : "Links")
    warn(message)
  }
  function reorder(id: string, to: number) {
    const ordered = [...visible]
    const from = ordered.findIndex((w) => w.id === id)
    if (from < 0 || to < 0 || to >= ordered.length || to === from) return
    ordered.splice(to, 0, ...ordered.splice(from, 1))
    change({ items: [...ordered, ...page.items.filter((w) => !w.visible)] })
  }
  async function loadMore() {
    const res = await fetch(
      `/api/artist/${page.address}/tokens?page=${cursor}&pageSize=${limit}&format=editor`,
    )
    if (!res.ok) throw Error("Could not load more works. Try again.")
    const data: { items: PageWork[]; hasMore: boolean } = await res.json()
    const loaded = new Set(page.items.map((w) => w.id))
    const added = data.items.filter((w) => !loaded.has(w.id)).map((w) => ({ ...w, visible: false }))
    set((p) => ({ ...p, items: [...p.items, ...added] }))
    next(data.hasMore ? cursor + 1 : 0)
  }
  function loadDraft(p: ArtistPage) {
    set(p)
    switchTab("Works")
    show(null)
    touch(true)
    tell("Draft opened.")
  }
  async function openFile(file: File) {
    if (file.size > 35_000_000) throw Error("Choose a draft under 35 MB.")
    const p = readDraft(await file.text(), page)
    if (!dirty) return loadDraft(p)
    replace(p)
    show("replace")
  }
  async function publish(remove: boolean) {
    if (!enabled || !address || address.toLowerCase() !== page.address)
      throw Error("Connect the artist’s wallet.")
    if (!remove && (missing || issue(page)))
      throw Error(issue(page) || "Reload to recover missing works.")
    const change: PageChange = {
      address: page.address as Address,
      revision: version,
      expires: Math.floor(Date.now() / 1000) + 300,
      selection: remove ? null : selectionFor(page),
    }
    const message = pageMessage(change, location.origin)
    const signature = await signMessageAsync({ account: address, message }).catch(() => null)
    if (!signature) throw Error("Signature canceled or unavailable. Your page has not changed.")
    const result = await fetch(`/api/artist/${page.address}/page`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...change, signature }),
    })
    const data = await result.json()
    if (!result.ok) throw Error(data.error || "Could not update your page.")
    increment(data.revision)
    publishedNow(!remove)
    if (!remove) {
      remember(page)
      touch(false)
    } else {
      unresolved(false)
      remember({
        ...emptyPage(page.address, artistName),
        items: initial.items.map((w) => ({ ...w, visible: false, text: "" })),
      })
      touch(true)
    }
    show(null)
    tell(remove ? "Edits removed from PND. Your changes are still open here." : "Page published on PND.")
    router.refresh()
  }
  const message = (
    <>
      {error && (
        <p role="alert" className="pageStatus">
          {error}
        </p>
      )}
      {status && (
        <p role="status" className="pageStatus">
          {status}
        </p>
      )}
      {busy && (
        <p role="status" className="pageStatus">
          {modal === "publish" || modal === "remove"
            ? "Waiting for signature and confirmation…"
            : "Working…"}
        </p>
      )}
    </>
  )
  return (
    <div className="pageDesk">
      <div className="pageControls">
        <div className="editorHeading">
          <h1>Artist page</h1>
          <a className="switchProject" href={`/artist/${page.address}`} target="_blank" rel="noreferrer">
            View page <Icon name="open" />
          </a>
        </div>
        <div className="editTabs" aria-label="Edit artist page">
          {tabs.map((t) => (
            <button
              key={t}
              aria-pressed={t === tab}
              onClick={() => {
                switchTab(t)
                warn("")
              }}
            >
              {t}
            </button>
          ))}
        </div>
        <fieldset className="editPanel" disabled={busy}>
          {tab === "Works" && (
            <>
              <div className="editBlurb">
                <span>{visible.length ? "Work order" : "Works"}</span>
                {(page.items.length > 0 || cursor > 0) && (
                  <button onClick={() => show("select")}>
                    Select works <Icon name="plus" />
                  </button>
                )}
              </div>
              <div className="pickedWorks">
                {visible.map((w, i) => (
                  <div
                    key={w.id}
                    draggable
                    onDragStart={() => drag(w.id)}
                    onDragEnd={() => drag("")}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault()
                      reorder(dragging, i)
                      drag("")
                    }}
                  >
                    <button
                      onClick={() => {
                        edit(w)
                        show("edit")
                      }}
                    >
                      <Still work={w} />
                      <span>
                        {w.title}
                        <small>
                          {!i
                            ? "Featured work"
                            : w.text
                              ? "Edit note"
                              : w.program || w.programUrl
                                ? "Generative work"
                                : "Add note"}
                        </small>
                      </span>
                    </button>
                    <div>
                      <button
                        className="ic"
                        aria-label={`Move ${w.title} up`}
                        disabled={!i}
                        onClick={() => reorder(w.id, i - 1)}
                      >
                        <Icon name="arrow" angle={-90} />
                      </button>
                      <button
                        className="ic"
                        aria-label={`Move ${w.title} down`}
                        disabled={i === visible.length - 1}
                        onClick={() => reorder(w.id, i + 1)}
                      >
                        <Icon name="arrow" angle={90} />
                      </button>
                      <button
                        className="ic"
                        aria-label={`Edit ${w.title}`}
                        onClick={() => {
                          edit(w)
                          show("edit")
                        }}
                      >
                        <Icon name="edit" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              {!page.items.length && !cursor && <p className="pageStatus">No indexed works found.</p>}
              <label className="row">
                Show current auctions
                <input type="checkbox" checked={page.sales} onChange={(e) => change({ sales: e.target.checked })} />
              </label>
              {recover && (
                <label>
                  Recover a previous draft for this artist
                  <input type="file" accept=".json" onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ""
                    if (file) void run(() => openFile(file))
                  }} />
                </label>
              )}
            </>
          )}
          {tab === "About" && (
            <>
              <label>
                Artist name
                <input
                  maxLength={54}
                  value={page.name}
                  onChange={(e) => change({ name: e.target.value })}
                />
              </label>
              <label>
                Artist statement
                <textarea
                  rows={7}
                  maxLength={650}
                  value={page.statement}
                  onChange={(e) => change({ statement: e.target.value })}
                />
              </label>
            </>
          )}
          {tab === "Links" && (
            <>
              <label>
                Website
                <input
                  type="url"
                  placeholder="https://"
                  maxLength={350}
                  value={page.url}
                  onChange={(e) => change({ url: e.target.value })}
                />
              </label>
              <label>
                Other link label
                <input
                  maxLength={38}
                  value={page.label}
                  onChange={(e) => change({ label: e.target.value })}
                />
              </label>
              <label>
                Other link
                <input
                  type="url"
                  placeholder="https://"
                  maxLength={350}
                  value={page.extra}
                  onChange={(e) => change({ extra: e.target.value })}
                />
              </label>
            </>
          )}
        </fieldset>
        <div className="editorEnd">
          {!modal && message}
          {enabled && (
            <button className="prime publish" disabled={busy || missing || !visible.length} onClick={confirmPublish}>
              Publish on PND <Icon name="arrow" />
            </button>
          )}
          {!enabled && <small>Publishing is unavailable.</small>}
          {missing && <small>Some published works could not load. Reload before publishing.</small>}
          {dirty && (
            <button className="pageStatus block" disabled={busy} onClick={() => show("reset")}>
              Discard changes
            </button>
          )}
          {live && enabled && (
            <button className="pageStatus block" disabled={busy} onClick={() => show("remove")}>
              Remove page edits from PND
            </button>
          )}
        </div>
      </div>
      <div className="pagePreview">
        <div className="canvasBar">Featured works preview</div>
        <div className="previewHolder">
          <Folio key={visible[0]?.id} page={page} mini preview />
        </div>
      </div>
      {modal && (
        <Panel title={titles[modal]} close={() => { if (!busy) show(null) }}>
          {modal === "edit" && work && (
            <fieldset disabled={busy}>
              <div className="editWorkImage">
                <Still work={work} />
              </div>
              <h3>{work.title}</h3>
              <label>
                Artist’s note
                <textarea
                  rows={4}
                  maxLength={600}
                  value={work.text}
                  onChange={(e) => edit({ ...work, text: e.target.value })}
                />
              </label>
              <button
                className="prime"
                onClick={() => {
                  change({ items: page.items.map((w) => (w.id === work.id ? work : w)) })
                  show(null)
                }}
              >
                Save changes <Icon name="arrow" />
              </button>
            </fieldset>
          )}
          {modal === "select" && (
            <fieldset disabled={busy}>
              <p>
                {visible.length} of {limit} works selected
              </p>
              <div className="selectWorks">
                {page.items.map((w) => (
                  <label key={w.id}>
                    <Still work={w} />
                    <span>{w.title}</span>
                    <input
                      type="checkbox"
                      checked={w.visible}
                      disabled={!w.visible && visible.length >= limit}
                      onChange={() =>
                        change({
                          items: page.items.map((item) =>
                            item.id === w.id ? { ...w, visible: !w.visible } : item,
                          ),
                        })
                      }
                    />
                  </label>
                ))}
              </div>
              {!!cursor && (
                <button className="row" onClick={() => run(loadMore)}>
                  Load more works <Icon name="plus" />
                </button>
              )}
              <button className="prime" onClick={() => show(null)}>
                Done <Icon name="arrow" />
              </button>
            </fieldset>
          )}
          {modal === "reset" && (
            <>
              <p>Discard unsaved changes to this page?</p>
              <button
                className="prime"
                onClick={() => {
                  set(saved)
                  next(hasMore ? 1 : 0)
                  touch(false)
                  show(null)
                  switchTab("Works")
                }}
              >
                Discard changes
              </button>
            </>
          )}
          {modal === "replace" && pending && (
            <>
              <p>Opening this draft will replace your unsaved changes.</p>
              <button className="prime" onClick={() => loadDraft(pending)}>
                Open draft
              </button>
            </>
          )}
          {modal === "publish" && (
            <>
              <p>
                Sign with your artist wallet to publish {visible.length}{" "}
                {visible.length === 1 ? "work" : "works"}, notes, profile and links on PND.
              </p>
              <small>
                Requires a standard wallet signature. No transaction or gas fee. Sales and ownership stay
                the same.
              </small>
              <button className="prime" disabled={busy} onClick={() => run(() => publish(false))}>
                Sign and publish <Icon name="arrow" />
              </button>
            </>
          )}
          {modal === "remove" && (
            <>
              <p>
                Your public page will return to the indexed works. Current auctions
                will stay online.
              </p>
              <button className="prime" disabled={busy} onClick={() => run(() => publish(true))}>
                Sign and remove edits <Icon name="arrow" />
              </button>
            </>
          )}
          {message}
        </Panel>
      )}
    </div>
  )
}
