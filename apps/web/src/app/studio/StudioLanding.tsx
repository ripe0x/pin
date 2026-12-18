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
  { title: "Auctions", action: "Plan an auction", href: "/studio/plan/auction" },
  { title: "Collections", action: "Plan a collection", href: "/studio/plan/collection" },
  { title: "Sites", action: "Compare auction hosting", href: "/sites" },
  { title: "Backups", action: "Back up your artwork", href: "/backups" },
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

export function StudioLanding({ children }: { children: ReactNode }) {
  const router = useRouter()
  const { address, isConnected } = useAccount()

  useEffect(() => {
    if (isConnected && address) router.replace(studioToolHref(address))
  }, [isConnected, address, router])

  return (
    <div className="studio-landing">
      <section className="studio-find">
        <div>
          <h1>Find <em>your artwork</em></h1>
          <p>Check where your files are stored and which services your work uses.</p>
          <DependencyScanForm studio />
          <div className="studio-links">
            <Link href="/studio/files" prefetch={false}>View sample report <Icon name="arrow" /></Link>
            <Link href="/studio/page-editor">Edit artist page <Icon name="arrow" /></Link>
          </div>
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
          <h2>Use your own art</h2>
          <p>Choose the works and layout for your artist page. Download the gallery to host on your own site.</p>
          <div className="studio-links">
            <Link href="/studio/page-editor">Open the page editor →</Link>
          </div>
          <div className="studio-links">
            {PUBLIC_ARTIST_LINKS.filter((link) =>
              link.href !== "/studio/page-editor" && !shortcuts.some((shortcut) => shortcut.href === link.href)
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
            <summary>All wallet tools</summary>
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
