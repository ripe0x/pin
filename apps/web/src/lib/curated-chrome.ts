/**
 * Site-chrome variants for curated project pages.
 *
 * Some curated collections own their whole page layout (the `customLayout`
 * descriptor field in mint-collections.ts) and need the site shell to step
 * back: a transparent navbar over the page's own background, no site footer
 * (the page ships its own), and no pt-16 offset (the page pads itself under
 * the fixed navbar).
 *
 * This module is consumed by client chrome components (Navbar,
 * SiteChromeShell) via usePathname(), so it must stay LEAN: no ABI imports,
 * no descriptor registry — only literal NEXT_PUBLIC_* reads (dynamic
 * process.env[name] lookups are not inlined into the client bundle; see the
 * note in mint-collections.ts).
 *
 * SYNC CONTRACT: a descriptor that sets `customLayout` (mint-collections.ts)
 * MUST have its slug + address mapped to immersive chrome here — the test
 * runner can't import the registry (extensionless imports), so this is a
 * documented invariant, exercised by curated-chrome.test.ts per collection.
 *
 * Homage's descriptor `address` resolves to `NEXT_PUBLIC_HOMAGE_MINTER_ADDRESS`
 * (the sovereign-rebuild's mint engine, not the separate pooled collection —
 * see mint-modules/homage.ts) since `/mint/[contract]` resolves by slug OR
 * the descriptor's primary `address`.
 */

export type SiteChrome = {
  /** "overlay-dark": transparent bg, no border, `dark`-scoped tokens. The
   *  page ships its own footer and pads itself under the fixed navbar. */
  navbar: "overlay-dark" | "gallery"
}

const DEFAULT_CHROME: SiteChrome = { navbar: "gallery" }
const IMMERSIVE_CHROME: SiteChrome = { navbar: "overlay-dark" }

/**
 * Chrome for a pathname. Only the curated COLLECTION page is immersive —
 * every other page, including token pages, uses the shared shell.
 */
export function chromeForPath(pathname: string): SiteChrome {
  // Keep these as literal reads so Next can inline them into the client bundle.
  // Reading on invocation also makes this pure helper straightforward to test.
  const homageAddress = (
    process.env.NEXT_PUBLIC_HOMAGE_MINTER_ADDRESS ?? ""
  ).toLowerCase()
  const homageCollection = (
    process.env.NEXT_PUBLIC_HOMAGE_COLLECTION_ADDRESS ?? ""
  ).toLowerCase()
  const m = pathname.match(/^\/mint\/([^/]+)\/?$/)
  const seg = m?.[1]?.toLowerCase()
  if (seg && (seg === "homage" || (homageAddress !== "" && seg === homageAddress))) {
    return IMMERSIVE_CHROME
  }
  // The homage collection's own page and its one-segment sub-pages (redeem and
  // each token detail: /collections/<pooled address>, .../redeem, .../<tokenId>)
  // are skinned and immersive, matching /mint/homage. Deeper routes (e.g. a
  // token's /live doc) fall through to the shared shell. The literal `homage`
  // slug is the pre-deploy landing (/collections/homage), immersive in the same
  // way before the pooled address exists.
  const c = pathname.match(/^\/collections\/([^/]+)(?:\/[^/]+)?\/?$/)?.[1]?.toLowerCase()
  if (c && (c === "homage" || (homageCollection !== "" && c === homageCollection))) {
    return IMMERSIVE_CHROME
  }
  return DEFAULT_CHROME
}

// The Studio strip and the owner tools use the same section for a deep link.
export function studioSection(path: string) {
  const page = path.split("?")[0].replace(/\/$/, "")
  if (["/auction/new", "/delist", "/studio/sales"].includes(page)) return "Sales"
  if (["/studio/create", "/studio/collections"].includes(page)) return "Collections"
  if (/^\/(muri|preserve)(\/|$)/.test(page)) return "My work"
  if (page !== "/studio" && !page.startsWith("/studio/")) return null
  switch (page.split("/")[3]) {
    case "tbd":
      return null
    case "auctions":
    case "listings":
    case "migrate":
    case "site":
      return "Sales"
    case "collections":
    case "create":
    case "mint-gate":
    case "sale":
      return "Collections"
    default:
      return "My work"
  }
}

export function discoverSection(path: string) {
  const page = path.split("?")[0].replace(/\/$/, "")
  if (page.startsWith("/tbd/")) return "/tbd"
  if (page.startsWith("/artist/")) return "/artists"
  if (page.startsWith("/auction/")) return "/auctions"
  if (page.startsWith("/mint/") || page.startsWith("/collections/")) return "/collections"
  return page
}

// Pages for browsing and reading. Anything on them that calls a wagmi hook
// fails to render, so a page that gains a wallet action must leave this list.
const WALLET_FREE = /^\/(?:|works|artists|collections|auctions|about|log|guides(?:\/delist)?|docs(?:\/.*)?|archive\/singularity)$/

export function usesWallet(path: string) {
  return !WALLET_FREE.test(path.length > 1 ? path.replace(/\/$/, "") : "/")
}
