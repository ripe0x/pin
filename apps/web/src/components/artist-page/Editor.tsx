"use client"

import { useEffect, useRef, useState } from "react"
import { useSignMessage, useAccount } from "wagmi"
import { type Address } from "viem"
import { useConnectModal } from "@rainbow-me/rainbowkit"
import { useRouter } from "next/navigation"
import { buildGallery, saveDownload } from "@/lib/gallery-export"
import { galleryDocument } from "@/lib/gallery-export-program"
import {
  draftJSON,
  httpsLink,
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
  edit: "Edit work",
  download: "Download",
  preview: "Page preview",
  site: "Gallery preview",
  reset: "Reset page?",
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
  example?: boolean
  revision?: number
  published?: boolean
  incomplete?: boolean
}

async function fileData(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error("Could not read this file."))
    reader.readAsDataURL(file)
  })
}

export function Editor({
  page: initial,
  enabled = false,
  example = false,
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
  const [site, html] = useState("")
  const [phone, resize] = useState(false)
  const [status, tell] = useState("")
  const [error, warn] = useState("")
  const [busy, wait] = useState(false)
  const [cursor, next] = useState(hasMore ? 1 : 0)
  const [pending, replace] = useState<ArtistPage>()
  const [dirty, touch] = useState(false)
  const [dragging, drag] = useState("")
  const draft = useRef<HTMLInputElement>(null),
    images = useRef<HTMLInputElement>(null)
  const { address } = useAccount()
  const { openConnectModal } = useConnectModal()
  const { signMessageAsync } = useSignMessage()
  const router = useRouter()
  const visible = selected(page)
  const local = !page.address
  const editorId = page.address || "local"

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
    if (action !== "site") html("")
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
  function ready(action: Action) {
    const message = issue(page)
    if (!message) return show(action)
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
  async function add(files: File[]) {
    if (page.items.length + files.length > limit) throw Error(`Choose up to ${limit} works.`)
    const added: PageWork[] = []
    let total = page.items.reduce((n, w) => n + w.img.length + (w.program?.length || 0), 0)
    for (const file of files) {
      if (!/^image\/(jpeg|webp|png)$/.test(file.type)) throw Error("Choose JPEG, PNG or WebP images.")
      total += Math.ceil((file.size * 4) / 3)
      if (total > 32_100_000 || file.size > 24_000_000)
        throw Error("Choose up to 24 MB of images and programs.")
      const img = await fileData(file)
      const check = new Image()
      check.src = img
      try {
        await check.decode()
      } catch {
        throw Error("Could not open " + file.name)
      }
      added.push({
        id: "file-" + crypto.randomUUID(),
        img,
        title: file.name.replace(/\.[^.]+$/, "").slice(0, 110) || "Untitled",
        url: "",
        text: "",
        visible: true,
      })
    }
    change({ items: [...page.items, ...added] })
  }
  async function attach(file: File) {
    if (!work) return
    if (!/\.html?$/i.test(file.name) || file.size > 11_999_970)
      throw Error("Choose a self-contained HTML file under 12 MB.")
    const program = (await fileData(file)).replace(/^data:[^,]+,/, "data:text/html;base64,")
    if (!galleryDocument(program)) throw Error("Could not read this HTML file.")
    if (
      page.items.reduce(
        (n, w) => n + w.img.length + (w.id === work.id ? 0 : w.program?.length || 0),
        program.length,
      ) > 32_100_000
    )
      throw Error("Choose up to 24 MB of images and programs.")
    edit({ ...work, program })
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
    touch(false)
    tell("Draft opened.")
  }
  async function openFile(file: File) {
    if (file.size > 35_000_000) throw Error("Choose a draft under 35 MB.")
    const p = readDraft(await file.text(), page)
    if (!dirty) return loadDraft(p)
    replace(p)
    show("replace")
  }
  function saveDraft() {
    saveDownload("artist-page.json", new Blob([draftJSON(page)], { type: "application/json" }))
    touch(false)
    show(null)
    tell("Draft downloaded.")
  }
  async function gallery(download: boolean) {
    if (issue(page)) return ready("download")
    const document = await buildGallery(page)
    if (download) {
      saveDownload("index.html", new Blob([document], { type: "text/html;charset=utf-8" }))
      show(null)
      tell("Gallery downloaded.")
    } else {
      html(document)
      show("site")
    }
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
      touch(true)
    }
    show(null)
    tell(remove ? "Edits removed from PND. Your draft is still open." : "Page published on PND.")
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
          <h1>{example ? "Example page" : "Artist page"}</h1>
          {example ? (
            <a className="switchProject" href="/studio/page-editor">
              New draft <Icon name="plus" />
            </a>
          ) : local ? (
            address ? (
              <a className="switchProject" href={`/studio/page-editor?artist=${address.toLowerCase()}`}>
                Edit on PND <Icon name="arrow" />
              </a>
            ) : (
              <span className="switchProject">Local draft</span>
            )
          ) : (
            <a
              className="switchProject"
              href={`/artist/${page.address}`}
              target="_blank"
              rel="noreferrer"
            >
              View page <Icon name="open" />
            </a>
          )}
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
        <input
          ref={images}
          hidden
          type="file"
          multiple
          accept="image/jpeg,image/webp,image/png"
          onChange={(e) => {
            const files = Array.from(e.target.files || [])
            e.target.value = ""
            if (files.length) void run(() => add(files))
          }}
        />
        <fieldset className="editPanel" disabled={busy}>
          {tab === "Works" && (
            <>
              <div className="editBlurb">
                <span>{visible.length ? "Work order" : "Works"}</span>
                {(page.items.length > 0 || !local) && (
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
              {!visible.length &&
                (local ? (
                  <>
                    <button className="uploadButton" onClick={() => images.current?.click()}>
                      <Icon name="plus" />
                      Add artwork
                    </button>
                    <p className="pageStatus">
                      JPEG, PNG or WebP. Up to 24 works and 24 MB total. Files stay on this device.
                    </p>
                    <p className="pageStatus">
                      For generative art, add a still image first. Then edit the work to attach its HTML
                      file.
                    </p>
                    <div className="row">
                      {address ? (
                        <a href={`/studio/page-editor?artist=${address.toLowerCase()}`}>
                          Edit my page on PND <Icon name="arrow" />
                        </a>
                      ) : (
                        <button onClick={openConnectModal}>
                          Connect wallet to edit your page on PND <Icon name="arrow" />
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="pageStatus">
                    {page.items.length ? "Select at least one work." : "No indexed works found."}
                  </p>
                ))}
              {!local && (
                <label className="row">
                  Show auctions
                  <input
                    type="checkbox"
                    checked={page.sales}
                    onChange={(e) => change({ sales: e.target.checked })}
                  />
                </label>
              )}
              <div className="editShortcuts">
                {local && !!visible.length && (
                  <button onClick={() => images.current?.click()}>
                    Add artwork <Icon name="plus" />
                  </button>
                )}
                {local && !page.items.length && (
                  <a href="/studio/page-editor?example=1">
                    Try an example <Icon name="arrow" />
                  </a>
                )}
                {!local && (
                  <a href="/studio/page-editor" target="_blank" rel="noreferrer">
                    Use local files <Icon name="open" />
                  </a>
                )}
                <button onClick={() => draft.current?.click()}>
                  Open draft <Icon name="open" />
                </button>
                <button onClick={() => show("reset")}>Reset</button>
              </div>
              <input
                ref={draft}
                hidden
                type="file"
                accept=".json"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ""
                  if (file) void run(() => openFile(file))
                }}
              />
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
          <div className="editActions">
            <button disabled={busy} className="prime" onClick={() => ready("preview")}>
              Preview page <Icon name="arrow" />
            </button>
            <button disabled={busy} className="saveDraft" onClick={() => show("download")}>
              Download <Icon name="download" />
            </button>
          </div>
          {!local && enabled && (
            <button className="prime publish" disabled={busy || missing} onClick={() => ready("publish")}>
              Publish on PND <Icon name="arrow" />
            </button>
          )}
          {example && <small>Only you can see these changes.</small>}
          {!local && !example && !enabled && <small>Publishing is unavailable.</small>}
          {missing && <small>Some published works could not load. Reload before publishing.</small>}
          {live && enabled && (
            <button className="pageStatus" disabled={busy} onClick={() => show("remove")}>
              Remove page edits from PND
            </button>
          )}
          <small>Download a draft before closing this tab.</small>
        </div>
      </div>
      <div className="pagePreview">
        <div className="canvasBar">
          <span>Page preview</span>
          <div>
            <button aria-pressed={!phone} onClick={() => resize(false)}>
              Desktop
            </button>
            <button aria-pressed={phone} onClick={() => resize(true)}>
              Phone
            </button>
          </div>
        </div>
        <div className={phone ? "previewHolder miniPhone" : "previewHolder"}>
          {local && !visible.length ? (
            <div className="blankPage">
              <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden>
                <path d="M2 5h20v14H2z" />
              </svg>
              <h2>Add your artwork</h2>
              <button className="prime" disabled={busy} onClick={() => images.current?.click()}>
                Add images <Icon name="plus" />
              </button>
            </div>
          ) : (
            <Folio key={editorId + visible[0]?.id} page={page} mini preview />
          )}
        </div>
      </div>
      {modal && (
        <Panel
          title={titles[modal]}
          close={() => {
            if (!busy) show(modal === "site" ? "download" : null)
          }}
          wide={modal === "preview" || modal === "site"}
        >
          {modal === "preview" && <Folio page={page} preview />}
          {modal === "site" && (
            <iframe
              className="siteFrame"
              title="Standalone gallery"
              sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
              referrerPolicy="no-referrer"
              srcDoc={site}
            />
          )}
          {modal === "edit" && work && (
            <fieldset disabled={busy}>
              <div className="editWorkImage">
                <Still work={work} />
              </div>
              {local ? (
                <>
                  <label>
                    Title
                    <input
                      maxLength={110}
                      value={work.title}
                      onChange={(e) => edit({ ...work, title: e.target.value })}
                    />
                  </label>
                  <label>
                    Work link
                    <input
                      type="url"
                      placeholder="https://"
                      maxLength={350}
                      value={work.url}
                      onChange={(e) => edit({ ...work, url: e.target.value })}
                    />
                  </label>
                </>
              ) : (
                <h3>{work.title}</h3>
              )}
              <label>
                Artist’s note
                <textarea
                  rows={4}
                  maxLength={600}
                  value={work.text}
                  onChange={(e) => edit({ ...work, text: e.target.value })}
                />
              </label>
              {local &&
                (work.program ? (
                  <button className="row" onClick={() => edit({ ...work, program: undefined })}>
                    Remove HTML file <Icon name="close" />
                  </button>
                ) : (
                  <label>
                    Generative artwork (optional)
                    <input
                      type="file"
                      accept=".html,.htm"
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        e.target.value = ""
                        if (file) void run(() => attach(file))
                      }}
                    />
                    <small>Use a self-contained HTML file under 12 MB.</small>
                  </label>
                ))}
              <button
                className="prime"
                onClick={() => {
                  if (!work.title.trim()) return warn("Enter the title.")
                  if (local && work.url && !httpsLink(work.url))
                    return warn("Enter an HTTPS address for this work.")
                  change({ items: page.items.map((w) => (w.id === work.id ? work : w)) })
                  show(null)
                }}
              >
                Save changes <Icon name="arrow" />
              </button>
              {local && (
                <button
                  className="row"
                  onClick={() => {
                    change({ items: page.items.filter((w) => w.id !== work.id) })
                    show(null)
                  }}
                >
                  Remove work from draft <Icon name="close" />
                </button>
              )}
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
          {modal === "download" && (
            <fieldset disabled={busy}>
              <button className="row" onClick={saveDraft}>
                Download draft <Icon name="download" />
              </button>
              <small>
                {local
                  ? "JSON file with all images, programs and edits."
                  : "JSON file with edits and token IDs. Open it in this artist’s Studio."}
              </small>
              <h3 className="siteOptions">Standalone gallery</h3>
              <p>One HTML file with the selected works. Open it offline or upload it to your host.</p>
              <fieldset className="themeOptions">
                <legend>Background</legend>
                {(["ink", "paper", "white"] as const).map((t) => (
                  <button key={t} aria-pressed={t === page.tone} onClick={() => change({ tone: t })}>
                    {t === "ink" ? "Black" : t === "paper" ? "Paper" : "White"}
                  </button>
                ))}
              </fieldset>
              <fieldset className="themeOptions">
                <legend>Opening view</legend>
                {(["solo", "index"] as const).map((t) => (
                  <button key={t} aria-pressed={t === page.layout} onClick={() => change({ layout: t })}>
                    {t === "solo" ? "Featured work" : "Index"}
                  </button>
                ))}
              </fieldset>
              <button className="row" onClick={() => run(() => gallery(false))}>
                Preview gallery <Icon name="arrow" />
              </button>
              <button className="prime" onClick={() => run(() => gallery(true))}>
                Download gallery <Icon name="download" />
              </button>
              <small>
                24 MB of images and self-contained HTML. Videos and auctions open on the work page.
              </small>
              <a className="row" href="/sites?host=fork" target="_blank" rel="noreferrer">
                Host your own auctions <Icon name="open" />
              </a>
            </fieldset>
          )}
          {modal === "reset" && (
            <>
              <p>
                {local
                  ? "Clear all work and edits in this draft?"
                  : "Discard changes since you opened or published this page?"}
              </p>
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
                Reset draft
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
                Your public page will return to the default selection. Your indexed works and auctions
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
