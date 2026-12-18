"use client"

import { useEffect, type ReactNode } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useAccount } from "wagmi"
import { ConnectButton } from "@rainbow-me/rainbowkit"
import { Icon } from "@/components/artist-page/PageChrome"
import { DependencyScanForm } from "@/components/dependency/DependencyScanForm"
import { PUBLIC_ARTIST_LINKS, studioToolHref, studioTools } from "@/lib/studio-tools"

const shortcuts = [
  { title: "Auctions", action: "Start an auction", href: "/auction/new" },
  { title: "Collections", action: "Create a collection", href: "/studio/create" },
  { title: "Sites", action: "Set up your own site", href: "/sites" },
  { title: "Preservation", action: "Find Foundation files", href: "/preserve" },
]

function ConnectWallet() {
  return (
    <ConnectButton.Custom>
      {({ openConnectModal }) => (
        <button type="button" onClick={openConnectModal}>
          Connect wallet <Icon name="arrow" />
        </button>
      )}
    </ConnectButton.Custom>
  )
}

export function StudioLanding({ children, create }: { children: ReactNode; create?: boolean }) {
  const router = useRouter()
  const { address, isConnected } = useAccount()

  useEffect(() => {
    if (isConnected && address) router.replace(studioToolHref(address, create ? "create" : undefined))
  }, [isConnected, address, create, router])

  if (create) {
    return (
      <div className="studio-landing">
        <section className="studio-find">
          <div>
            <h1>Create a <em>collection</em></h1>
            <p>Connect your wallet to open collection setup. You’ll need a deployed renderer contract.</p>
            <div className="studio-links">
              <ConnectWallet />
              <Link href="/docs/surface/guides/surface-v2">Surface guide <Icon name="arrow" /></Link>
            </div>
          </div>
          {children}
        </section>
      </div>
    )
  }

  return (
    <div className="studio-landing">
      <section className="studio-find">
        <div>
          <h1>Find <em>your artwork</em></h1>
          <p>Enter your wallet address to see which contracts and services your work relies on.</p>
          <DependencyScanForm studio />
        </div>
        {children}
      </section>

      <nav aria-label="Studio shortcuts" className="studio-shortcuts">
        {shortcuts.map(({ title, action, href }) => (
          <Link key={href} href={href}>
            <strong>{title}</strong>
            {action} <Icon name="arrow" />
          </Link>
        ))}
      </nav>

      <section className="studio-directory">
        <div>
          <h2>Artist page</h2>
          <p>Choose which works to feature on PND. You can also publish the gallery on your own domain.</p>
          <div className="studio-links">
            <Link href="/studio/page-editor">Open the page editor →</Link>
          </div>
          <div className="studio-links">
            {PUBLIC_ARTIST_LINKS.filter((link) =>
              link.href !== "/studio/page-editor" && link.href !== "/dependency" && !shortcuts.some((shortcut) => shortcut.href === link.href)
            ).map((link) => (
              <Link key={link.href} href={link.href}>{link.label} →</Link>
            ))}
          </div>
        </div>
        <div>
          <h2>Manage your work</h2>
          <p>Connect the wallet you use for your work to open your studio.</p>
          <div className="studio-links"><ConnectWallet /></div>
          <details>
            <summary>All Studio tools</summary>
            <dl>
              {studioTools().map((tool) => (
                <div key={tool.id}>
                  <dt>{tool.label}</dt>
                  <dd>{tool.description}</dd>
                </div>
              ))}
            </dl>
          </details>
        </div>
      </section>
    </div>
  )
}
