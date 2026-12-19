"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useAccount } from "wagmi"
import { Logo } from "@/components/Logo"
import { WalletButton } from "@/components/WalletButton"
import { useArtistSearch } from "@/components/useArtistSearch"
import { discoverSection, studioSection } from "@/lib/curated-chrome"
import { studioToolHref } from "@/lib/studio-tools"

const paths = {
  arrow: "M3 12h18m-8-8 8 8-8 8",
  open: "M5 19 19 5M5 5h14v14",
  save: "M5 3h14v18l-7-5-7 5z",
  search: "M17 17l5 5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0",
  close: "M5 5l14 14M5 19 19 5",
  zoom: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  edit: "M4 20l1-5L17 3l4 4L9 19zM14 6l4 4",
  download: "M12 2v14m-6-6 6 6 6-6M3 15v6h18v-6",
  plus: "M3 12h18M12 3v18",
}
export function Icon({ name, angle = 0 }: { name: keyof typeof paths; angle?: number }) {
  return (
    <svg
      className="i"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ transform: `rotate(${angle}deg)` }}
    >
      <path d={paths[name]} />
    </svg>
  )
}

export function Panel({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? "pnd-panel pnd-wide" : "pnd-panel"}
      aria-label={title}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div>
        <div className="panel-head">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

const storageKey = "pnd.saved-artists"
function saved(): Record<string, string> {
  try {
    const entries = Object.entries<string>(JSON.parse(localStorage.getItem(storageKey) || "{}"))
    return Object.fromEntries(
      entries.filter(([id, name]) => /^[a-zA-Z0-9_.-]+$/.test(id) && typeof name === "string"),
    )
  } catch {
    return {}
  }
}
export function SaveArtist({ id, name }: { id: string; name: string }) {
  const [active, set] = useState(false)
  const [error, fail] = useState(false)
  useEffect(() => {
    const update = () => set(!!saved()[id])
    update()
    window.addEventListener("storage", update)
    return () => window.removeEventListener("storage", update)
  }, [id])
  return (
    <button
      aria-pressed={active}
      onClick={() => {
        const list = saved()
        if (active) delete list[id]
        else list[id] = name
        try {
          localStorage.setItem(storageKey, JSON.stringify(list))
          set(!active)
          fail(false)
        } catch {
          fail(true)
        }
      }}
    >
      <Icon name="save" />
      {error ? "Storage unavailable" : active ? "Artist saved" : "Save artist"}
    </button>
  )
}

const primary = [
  ["All works", "/works"],
  ["Artists", "/artists"],
  ["Collections", "/collections"],
  ["Auctions", "/auctions"],
]
export function PageHeader() {
  const path = usePathname()
  const { address } = useAccount()
  const [panel, show] = useState<"search" | "saved" | null>(null)
  const close = () => show(null)
  const { query, setQuery, submit } = useArtistSearch(close)
  const own = address && path.toLowerCase() === "/artist/" + address.toLowerCase()
  const inStudio = studioSection(path)
  const discovery = discoverSection(path)
  const tools = [
    ["My work", "/studio"],
    ["Artist page", address ? studioToolHref(address, "artist-page") : "/studio/page-editor"],
    ["Auctions", address ? studioToolHref(address, "auctions") : "/auction/new"],
    ["Collections", address ? studioToolHref(address, "create") : "/studio/create"],
    ["Sites", "/sites"],
    ["Dependencies", address ? studioToolHref(address, "dependency") : "/dependency"],
  ]
  const artists = panel === "saved" ? Object.entries(saved()) : []
  return (
    <header className={`pnd-shell pnd-head${inStudio ? " in-studio" : ""}`}>
      <div className="pnd-top">
        <Link prefetch={false} href="/" aria-label="PND home" className="pnd-mark">
          <Logo />
          <span>
            Tools for
            <br />
            independent artists
          </span>
        </Link>
        <nav aria-label="Discover">
          {primary.map(([name, href]) => (
            <Link prefetch={false}
              key={href}
              href={href}
              aria-current={
                path === href ? "page" : discovery === href ? "location" : undefined
              }
            >
              {name}
            </Link>
          ))}
        </nav>
        <div className="pnd-actions">
          <button aria-label="Search artists" onClick={() => show("search")}>
            <Icon name="search" />
          </button>
          <button aria-label="Saved artists" onClick={() => show("saved")}>
            <Icon name="save" />
          </button>
          <Link prefetch={false} className="pnd-studio" href={own ? studioToolHref(address, "artist-page") : "/studio"}>
            {own ? "Edit page" : "Artist studio"} <Icon name="arrow" />
          </Link>
        </div>
      </div>
      {inStudio && (
        <nav aria-label="Studio" className="pnd-strip">
          {tools.map(([label, href]) => (
            <Link prefetch={false}
              key={label}
              href={href}
              aria-current={inStudio === label ? (path === href ? "page" : "location") : undefined}
            >
              {label}
            </Link>
          ))}
          {address && <WalletButton className="pnd-wallet" />}
        </nav>
      )}
      {panel && (
        <Panel title={panel === "search" ? "Search artists" : "Saved artists"} close={close}>
          {panel === "search" ? (
            <form onSubmit={submit}>
              <label>
                Wallet address or ENS name
                <input
                  required
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="name.eth"
                />
              </label>
              <button className="prime">
                Find artist <Icon name="arrow" />
              </button>
              <Link prefetch={false} className="row" href="/artists" onClick={close}>
                Browse all artists <Icon name="arrow" />
              </Link>
            </form>
          ) : artists.length ? (
            artists.map(([id, name]) => (
              <Link prefetch={false} className="row" key={id} href={`/artist/${id}`} onClick={close}>
                {name}
                <Icon name="arrow" />
              </Link>
            ))
          ) : (
            <p>Choose “Save artist” on an artist’s page to save it in this browser.</p>
          )}
        </Panel>
      )}
    </header>
  )
}

export function PageFooter() {
  return (
    <footer className="pnd-shell pnd-footer">
      <Link prefetch={false} aria-label="PND home" href="/">
        <Logo />
      </Link>
      <nav>
        {[
          ["About", "/about"],
          ["Guides", "/guides"],
          ["Artist studio", "/studio"],
          ["Artist sites", "/sites"],
          ["Preserve work", "/preserve"],
        ].map(([label, href]) => (
          <Link prefetch={false} href={href} key={label}>
            {label}
          </Link>
        ))}
      </nav>
      <WalletButton className="pnd-wallet" />
    </footer>
  )
}
