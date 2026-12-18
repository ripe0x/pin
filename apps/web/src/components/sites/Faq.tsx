import Link from "next/link"

export function Faq() {
  return (
    <section className="hosting-questions">
      <div>
        <h2>Artist sites</h2>
      </div>
      <div>
        <details>
          <summary>What happens if PND goes offline?</summary>
          <p>
            Your site reads your auction house directly from Ethereum. Collectors can keep bidding
            as long as your site and its connection to Ethereum are available. Artwork files may
            depend on other services. Check them in the <Link href="/dependency">dependency report</Link>.
          </p>
        </details>
        <details>
          <summary>What does the open-source site show?</summary>
          <p>
            The template reads auctions from your Sovereign V1 and V2 houses on Ethereum.
            It displays current and past auctions and supports bidding. For a gallery of other works,
            use the <Link href="/studio/page-editor">artist page editor</Link>.
          </p>
        </details>
        <details>
          <summary>What do I need to host my own site?</summary>
          <p>
            You need a copy of the code, a host that runs Next.js and the public wallet address
            that owns your auction house. Choose a hosting plan that allows sales. You manage
            the code, hosting account and domain renewals.
          </p>
        </details>
        <details>
          <summary>Can I use my own domain and artist name?</summary>
          <p>
            Yes. Connect your domain in your host’s settings. Set <code>NEXT_PUBLIC_SITE_URL</code> to
            your site’s HTTPS address and <code>NEXT_PUBLIC_ARTIST_NAME</code> to your display name.
            Redeploy after changing these settings. ENS is optional.
          </p>
        </details>
        <details>
          <summary>Can collectors bid on mobile?</summary>
          <p>
            Collectors can open the site in a wallet browser. To enable WalletConnect QR codes,
            set <code>NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID</code> on the host and redeploy.
          </p>
        </details>
        <details>
          <summary>How do I update or move the site?</summary>
          <p>
            Review changes in your GitHub fork before syncing and deploying. To move, deploy
            your working version with the same public settings on the new host. Check each
            auction link before switching the domain.
          </p>
        </details>
        <a href="https://x.com/ripe0x" target="_blank" rel="noopener noreferrer">Contact ripe ↗</a>
      </div>
    </section>
  )
}
