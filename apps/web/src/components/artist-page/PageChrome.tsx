"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Logo } from "@/components/Logo"
import { useWalletState } from "@/components/wallet-context"
import { discoverSection, studioSection } from "@/lib/curated-chrome"
import { studioToolHref } from "@/lib/studio-tools"

function LoadingWallet() {
  return <button type="button" className="pnd-wallet" disabled>Connect wallet</button>
}

const HeaderWallet = dynamic(() => import("./HeaderWallet"), { loading: LoadingWallet })
const WalletProviders = dynamic(() => import("../WalletProviders"), { loading: LoadingWallet })

// Keep the gallery browsable without loading wallet code or remounting the page.
function Account() {
  const { loaded, address } = useWalletState()
  const [requested, request] = useState(false)
  if (loaded) return <HeaderWallet />
  if (address || requested) return <WalletProviders><HeaderWallet requested={requested} /></WalletProviders>
  return <button type="button" className="pnd-wallet" onClick={() => request(true)}>Connect wallet</button>
}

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

const primary = [
  ["Works", "/works"],
  ["Artists", "/artists"],
  ["Releases", "/collections"],
  ["Auctions", "/auctions"],
  ["TBD", "/tbd"],
]
export function PageHeader() {
  const path = usePathname()
  const { address } = useWalletState()
  const inStudio = studioSection(path)
  const discovery = discoverSection(path)
  const tools = [
    ["My work", address ? studioToolHref(address) : "/studio"],
    ["Sales", address ? studioToolHref(address, "auctions") : "/studio/sales"],
    ["Collections", address ? studioToolHref(address, "collections") : "/studio/collections"],
  ]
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
          <Account />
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
        </nav>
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
      <nav aria-label="About PND">
        {[
          ["About", "/about"],
          ["Artist sites", "/sites"],
          ["Documentation", "/docs"],
        ].map(([label, href]) => (
          <Link prefetch={false} href={href} key={label}>
            {label}
          </Link>
        ))}
      </nav>
    </footer>
  )
}
