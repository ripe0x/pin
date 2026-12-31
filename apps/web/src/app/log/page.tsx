import { pageMetadata } from "@/lib/page-metadata"
import { ToolHeader, ToolPage } from "@/components/artist-page/ToolPage"

const TITLE = "Build log"
const DESCRIPTION =
  "What PND has shipped, in the order it shipped. A timeline of artist-owned infrastructure built one tool at a time."

export const metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: "/log",
})

type LogEntry = {
  /** ISO date or a short human label. Used both for the time element
   *  and the visible date marker on the timeline. */
  date: string
  title: string
  summary: string
  /** Optional in-app link, rendered as a small footer link on the
   *  entry. Use the path as the label when it is informative on its
   *  own (e.g. "/catalog"); otherwise pass a short verb phrase. */
  link?: { href: string; label: string }
}

// What goes in this log
// ─────────────────────
// Include only value-adding events. Moments where the work shipped
// something a person could newly do or see, or a milestone that
// matters to artists, collectors, or the project's story.
//
// Include:
//   • New capabilities. A flow, an action, support for a platform
//     or wallet pattern an artist couldn't use through PND before.
//   • New public surfaces. A new page, a new home-page state, a
//     new footer module, a new artist-facing template.
//   • Milestones. Mainnet deploys, the campaign hitting its
//     threshold, a project pivot, a contract becoming immutable.
//
// Skip:
//   • Polish and copy tweaks on something that already shipped
//     (e.g. "supporters footer now shows per-supporter mint counts":
//     the footer itself is the entry, the count column is not).
//   • Bug fixes, performance improvements, and reliability work,
//     unless the change unlocks a new user-visible capability.
//   • Internal infrastructure (indexers, caches, RPC plumbing)
//     that doesn't change what artists or collectors can do.
//   • Refactors, dependency bumps, design-system touch-ups.
//
// Rule of thumb: if the most honest summary is "X now also Y" or
// "X is faster / more reliable", it probably doesn't belong here.
// If it's "X is now possible", it does.
//
// Also: no em or en dashes in copy. Use periods, commas, or
// parentheses instead. Hyphens in compound words ("artist-owned",
// "multi-platform") are fine.
//
// Newest first.
const ENTRIES: LogEntry[] = [
  {
    date: "November 2, 2026",
    title: "Form of Solitude mint page",
    summary:
      "Anton Dubrovin's Form of Solitude gets a dedicated mint page and a place in the release venue. Collectors can mint through its Surface V2 sale and reveal the resulting onchain WebGL artwork.",
    link: { href: "/mint/form-of-solitude", label: "Form of Solitude" },
  },
  {
    date: "October 30, 2026",
    title: "Surface V2 primitives mainnet deployment",
    summary:
      "Surface V2 deploys as a token, fixed-price sale, allowlist gate, two clone factories, and a launcher. The token has one minter and owner-only settings; ownership renunciation fixes its configuration. The canonical sale uses a constant 5% referral share.",
    link: { href: "/docs/surface/guides/surface-v2", label: "Surface V2 integration guide" },
  },
  {
    date: "September 15, 2026",
    title: "Launch a collection with your own renderer",
    summary:
      "The Studio create flow starts with a renderer contract the artist has already deployed, then walks through collection details, sale terms, and deployment. The finished collection links directly to its public page and settings.",
    link: { href: "/studio", label: "Open Studio" },
  },
  {
    date: "September 14, 2026",
    title: "Manage collection contracts in Studio",
    summary:
      "Collection settings brings renderer selection, supply, royalties, minter permissions, creator attribution, and one-way locks into an owner and admin interface. Artists can pick an indexed collection or paste its address; the controls follow its Surface version.",
    link: { href: "/studio", label: "Open Studio" },
  },
  {
    date: "September 14, 2026",
    title: "First Surface V2 rehearsal on Sepolia",
    summary:
      "The first Surface V2 design reaches Sepolia with version-aware integration in PND. This rehearsal explores a sequential art core with supplied or external seeds and individual locks. It is later superseded by the primitive-first V2 design.",
    link: { href: "/docs/surface/contracts/surface-v2", label: "Current Surface V2 reference" },
  },
  {
    date: "September 8, 2026",
    title: "A release venue on the home page",
    summary:
      "The home page brings featured releases, available auctions, recent collections, and activity together. Visitors can discover work to collect and follow the artist behind it from the same page.",
    link: { href: "/", label: "Explore releases" },
  },
  {
    date: "September 7, 2026",
    title: "Auction V2 on artist-owned sites",
    summary:
      "The standalone artist-site template supports V2 auction houses alongside V1 history. Collectors can bid on ERC721 and ERC1155 auctions, retry deferred delivery, and withdraw refunds through the artist's own site.",
    link: { href: "/sites", label: "Artist-owned sites" },
  },
  {
    date: "September 4, 2026",
    title: "V2 auctions and a guided move from V1",
    summary:
      "PND adds listing and bidding for V2 auction houses, including ERC1155 edition lots, listing expiry, refund withdrawals, and actions for deferred delivery. A Studio flow helps house owners move eligible listings from V1 to a new V2 house.",
    link: { href: "/studio", label: "Manage an auction house" },
  },
  {
    date: "September 2, 2026",
    title: "Sovereign Auction House V2 mainnet deployment",
    summary:
      "The V2 auction implementation and factory deployed to Ethereum mainnet. V2 supports ERC721 and ERC1155 lots and keeps the bid and artwork escrowed when delivery fails, with retry and timeout-unwind paths. The deployed factory sets a 0% protocol fee.",
    link: { href: "/docs/auctions/contracts/sovereign-auction-house-v2", label: "Auction V2 reference" },
  },
  {
    date: "July 26, 2026",
    title: "Batch-edition release tools in preview",
    summary:
      "A public preview adds reusable edition release pages, batch views, and a deployment flow seeded with a work's settings. Studio sale settings lets artists configure the price, window, payout, and mint ceiling for subsequent batches.",
    link: { href: "/studio", label: "Open Studio" },
  },
  {
    date: "July 23, 2026",
    title: "Export and compare Homage artwork",
    summary:
      "Homage viewers can compare a CryptoPunk with its homage, save or copy a PNG, and export the animated conveyor as GIF or MP4 where supported by the browser.",
    link: { href: "/collections/homage", label: "View Homage to the Punk" },
  },
  {
    date: "July 22, 2026",
    title: "Homage to the Punk mint and gallery",
    summary:
      "A dedicated Homage release page connects onchain artwork, minting, a collection gallery, and redemption controls. The launch adds wallet eligibility checks and batch minting for the allowlist phase.",
    link: { href: "/collections/homage", label: "Homage to the Punk" },
  },
  {
    date: "July 22, 2026",
    title: "Surface V1 mainnet deployment",
    summary:
      "The Surface factory and its sequential, pooled, and canonical minter implementations deployed to Ethereum mainnet. Artist-owned collection clones separate the token contract from its renderer and sale logic, with no protocol fee in the canonical minter.",
    link: { href: "/docs/surface/overview", label: "Surface protocol reference" },
  },
  {
    date: "July 9, 2026",
    title: "Public protocol reference preview",
    summary:
      "A public docs section brings protocol overviews, contract APIs, integration guides, and downloadable ABIs together. The collection reference opens as a preview ahead of its contract deployment.",
    link: { href: "/docs", label: "Read the protocol reference" },
  },
  {
    date: "June 12, 2026",
    title: "An artist workspace, separate from the public profile",
    summary:
      "Studio brings listings, auctions, catalog management, and artist-site tools into one owner workspace. Public artist pages put the work first, with management available through Studio.",
    link: { href: "/studio", label: "Open Studio" },
  },
  {
    date: "June 11, 2026",
    title: "Foundation artist pages without joining PND",
    summary:
      "Foundation artists can have a public page showing discovered work before connecting a wallet or joining PND. Shared-contract mints and artist-deployed collections supply the initial gallery.",
  },
  {
    date: "June 3, 2026",
    title: "Mint through MURI on Manifold",
    summary:
      "Artists can mint new work through MURI on an existing Manifold contract, recording fallback artwork links and an integrity hash onchain. PND adds preservation indicators for indexed MURI work on gallery tiles and token pages.",
    link: { href: "/muri", label: "Mint with MURI" },
  },
  {
    date: "June 3, 2026",
    title: "Individual auction pages and sale history",
    summary:
      "Each Sovereign auction gets a shareable page with its bids, outcome, and settlement details. Token provenance links completed sales to their auction records, keeping separate auction runs visible.",
  },
  {
    date: "May 29, 2026",
    title: "Collect Mint editions through PND",
    summary:
      "Collectors can mint copies of an indexed Mint protocol edition directly from its token page while its mint window is open. Mint activity joins the home feed.",
  },
  {
    date: "May 29, 2026",
    title: "A preservation report for an artist's work",
    summary:
      "Dependency reports show where metadata and media live, gateway availability, and unresolved sources. Artists can sign a message recording which IPFS files they personally pinned, adding a self-declared preservation signal to their report.",
  },
  {
    date: "May 22, 2026",
    title: "Self-serve metadata refresh",
    summary:
      "Token pages on PND and on artist-owned sites now have a Refresh metadata button. Owners, creators, and site admins can force PND to re-fetch a token's title, image, and animation URL from the source contract, so reveals, corrections, and swapped media show up promptly instead of after the cache expires. Token metadata that failed to resolve on its first try (a transient gateway error, a slow IPFS pin) also self-heals on next view instead of staying blank for a week.",
  },
  {
    date: "May 21, 2026",
    title: "ERC1155 edition count and mint history",
    summary:
      "Token pages for editions (ERC1155 tokens with multiple copies) now show the total minted count and a per-mint provenance trail. Those fields were previously blank.",
  },
  {
    date: "May 21, 2026",
    title: "Off-platform auctions populate their token pages",
    summary:
      "When an artist uses the Sovereign auction contract on a token from a contract PND doesn't otherwise index (a random ERC-721 they own), the token's page now shows artist, owner, image, and provenance. Previously only the auction panel rendered; the rest of the page was blank.",
  },
  {
    date: "May 21, 2026",
    title: "IPNS token URIs and media resolve",
    summary:
      "Tokens whose tokenURI or embedded image points at ipns:// now load. PND previously only recognized ipfs:// and HTTPS gateways, so IPNS-backed metadata fell through to a failed fetch and the token showed a placeholder.",
  },
  {
    date: "May 21, 2026",
    title: "Catalog page pre-fills from PND's indexed work",
    summary:
      "When a catalog owner visits their own /catalog/[address] page, a checklist of work PND has indexed for that address appears inline, pre-normalized against what's already declared onchain. The owner can tick the works they want to include and sign a batched commit without leaving the page. Catalog import via a self-published feed lives on as a separate route for sources PND doesn't index.",
    link: { href: "/catalog", label: "/catalog" },
  },
  {
    date: "May 21, 2026",
    title: "Backend rebuild: a worker that keeps the database warm",
    summary:
      "PND moved to a three-app architecture. The web app reads only from Postgres. A long-running worker owns every onchain scan, metadata fetch, and ENS lookup, and writes the results to the database the web app reads. A separate Ponder indexer tracks a small set of fixed shared contracts. The web app no longer hits the chain on a request path.",
  },
  {
    date: "May 15, 2026",
    title: "Mint protocol (Visualize Value) support",
    summary:
      "PND now reads work minted via Mint, the open ERC-1155 minting platform from Visualize Value. Artists who deploy a Mint collection are picked up automatically, and their tokens show on artist pages alongside Foundation, Sovereign, SuperRare V2, Manifold, and Transient Labs.",
  },
  {
    date: "May 14, 2026",
    title: "Catalog import planner",
    summary:
      "/artist/[address]/import turns an artist's self-published registry (currently Bryan Brinkman's JSON-LD feed at bryanbrinkman.com/api/artworks) into a one-click bulk-import flow for the Catalog contract. The planner filters to mainnet, deduplicates against what's already onchain, surfaces non-mainnet and off-chain entries transparently, and batches the writes into a few multicall transactions.",
  },
  {
    date: "May 14, 2026",
    title: "Indexed every artist active on a supported platform",
    summary:
      "PND now keeps a server-side index of every address that has acted as an artist on a contract PND supports (Sovereign house owners, Foundation creators and minters, Catalog declarants), and a per-artist index of their work across every supported platform (Foundation, Sovereign, Manifold, SuperRare V2, Transient Labs). The data lives in PND's own database, not refetched against the chain on each page load.",
  },
  {
    date: "May 13, 2026",
    title: "Catalog mainnet deploy + /catalog and /dependency pages",
    summary:
      "The Catalog contract went live on Ethereum mainnet. Artists can publish an authoritative onchain list of which contracts, tokens, and token ranges belong to their public record. /catalog/[address] is the read view and the owner's edit flow. /dependency/[address] is a contract-centric companion that asks which artist any given contract belongs to. The artist page surfaces a compact Catalog section when an artist has declared anything.",
  },
  {
    date: "May 12, 2026",
    title: "/delist landing page",
    summary:
      "A dedicated /delist page explains the bulk-cancel tool and previews any wallet's active Foundation and SuperRare listings without requiring a connection. Paste an address or ENS to see what's listed. Connect that wallet to cancel selected rows.",
  },
  {
    date: "May 11, 2026",
    title: "Guides section, with the first guide on auction contracts",
    summary:
      "/auctions explains the artist-owned auction contracts in plain language. Who deploys and owns each contract, how listing, bidding, and settlement actually happen, what continues to work if the PND frontend disappears, and the tradeoffs against a shared platform contract. Linked from a new /guides hub and from a new 'For artists' dropdown in the navbar.",
  },
  {
    date: "May 11, 2026",
    title: "Build log added",
    summary:
      "This page. A timeline of what PND has shipped, in the order it shipped.",
  },
  {
    date: "May 9, 2026",
    title: "funding-works campaign hit its threshold",
    summary:
      "The FundingWorksRipe campaign funding PND closed past its minimum threshold. Supporters minted, streams activated, and the work continues without VC money or platform fees.",
  },
  {
    date: "May 6, 2026",
    title: "About page added",
    summary:
      "/about explains what PND is, why it started, and what it has shipped so far.",
  },
  {
    date: "May 6, 2026",
    title: "Supporters thanked in the global footer",
    summary:
      "Every page now thanks the people who minted from the funding-works campaign that funds PND.",
  },
  {
    date: "May 5, 2026",
    title: "Activity feed promoted to the home page",
    summary:
      "The home page now shows a live, lazy-loading feed of auctions, bids, mints, and settlements across the platforms PND covers.",
  },
  {
    date: "May 3, 2026",
    title: "/sites landing page + fork-friendly deploys",
    summary:
      "A dedicated /sites page explains the self-hosted artist site option. The deploy path was reshaped so an artist can fork the template and deploy to Netlify with only a wallet address. No PND-issued keys required.",
  },
  {
    date: "May 2, 2026",
    title: "Artist-owned site template MVP",
    summary:
      "A standalone Next.js template that reads an artist's auction contract directly, with the same design system as the main PND app.",
  },
  {
    date: "May 1, 2026",
    title: "Transient Labs support + /auction/new for any owned ERC-721",
    summary:
      "PND now reads Transient Labs galleries and bid histories. Artists can also start an auction on any ERC-721 they own, not just tokens from a supported platform.",
  },
  {
    date: "April 30, 2026",
    title: "Platform adapters: SuperRare V2, Manifold, Foundation",
    summary:
      "PND moved from being Foundation-specific to a multi-platform reader. Artist galleries, collector views, last-sale lookups, and auction interactions now loop over a registered set of platform adapters.",
  },
  {
    date: "April 30, 2026",
    title: "Multi-platform delist + relist",
    summary:
      "Artists can delist from Foundation and SuperRare V2 in a single flow, then relist into their own auction contract.",
  },
  {
    date: "April 29, 2026",
    title: "Home: work + artist grid",
    summary:
      "The home page replaced its search-only landing with a shuffled grid of work and artists.",
  },
  {
    date: "April 27, 2026",
    title: "Sovereign Auction House v1.0.0 mainnet deploy",
    summary:
      "The artist-owned auction contract went live on Ethereum mainnet. Immutable, zero platform fee, no admin role, no PND-controlled upgrade path.",
  },
  {
    date: "April 27, 2026",
    title: "Migrate UI: Foundation → Sovereign",
    summary:
      "A guided flow to delist a token from Foundation and relist it into the artist's own Sovereign auction contract in one session.",
  },
  {
    date: "April 26, 2026",
    title: "Bulk delist from Foundation (EIP-5792)",
    summary:
      "Artists can delist many Foundation listings at once. Wallets that support EIP-5792 batch the calls; others fall back to one-by-one.",
  },
  {
    date: "April 25, 2026",
    title: "Foundation reserve auction panel with onchain bidding",
    summary:
      "After Foundation's frontend went offline, PND added a panel for placing bids, viewing bid history, and resolving ENS on existing Foundation reserve auctions.",
  },
  {
    date: "April 16, 2026",
    title: "Artist profile + preserve flow",
    summary:
      "The first usable shape of PND: an artist profile with a Preserve flow that discovers the tokens an artist had on Foundation and lets them pin the media to IPFS through their own pinning provider.",
  },
]

export default function LogPage() {
  return (
    <ToolPage>
      <ToolHeader title="Build log" />
      <Timeline entries={ENTRIES} />
    </ToolPage>
  )
}

function Timeline({ entries }: { entries: LogEntry[] }) {
  return (
    <ol className="relative space-y-10 border-l border-gray-200 pl-6">
      {entries.map((entry, i) => (
        <TimelineItem key={i} entry={entry} />
      ))}
    </ol>
  )
}

function TimelineItem({ entry }: { entry: LogEntry }) {
  return (
    <li className="relative">
      {/* Dot on the timeline rail. The rail sits at the parent's left
          border (border-l on the <ol>). The dot is positioned so its
          center lines up with the rail. */}
      <span
        aria-hidden
        className="absolute -left-[1.6rem] top-[0.55rem] h-2 w-2 rounded-full bg-fg"
      />
      <article className="space-y-3">
        <time className="pnd-tool-label block">
          {entry.date}
        </time>
        <h2 className="pnd-tool-heading">
          {entry.title}
        </h2>
        <p className="text-base text-fg-muted leading-relaxed">
          {entry.summary}
        </p>
        {entry.link && (
          <p className="text-sm">
            <a
              href={entry.link.href}
              className="font-mono text-fg underline decoration-gray-300 underline-offset-4 transition-colors hover:decoration-fg"
            >
              {entry.link.label}
            </a>
          </p>
        )}
      </article>
    </li>
  )
}
