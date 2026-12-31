# MURI integration

PND integrates the [MURI protocol](https://muri.yigitduman.com)
(`github.com/ygtdmn/muri-protocol`) for on-chain media permanence. MURI is
the on-chain endgame of PND's preservation thesis: instead of pinning a
single CID off-chain (what `/preserve` does), a MURI token stores **multiple
fallback artwork URIs + a SHA-256 integrity hash** on-chain, and its default
on-chain HTML viewer fetches each URI in order, verifies the hash, and renders
the first surviving copy.

## Contracts (mainnet)

| Contract | Address | Notes |
|----------|---------|-------|
| `MURIProtocol` (singleton) | `0x0000000000C2A0B63ab4aA971B08B905E5875b01` | Fixed shared registry. Deploy block `23754750`. |
| `MURIProtocolManifoldExtension` | `0x0FFc4A1906157248ae64F28fD259bB7a2790606C` | Manifold Creator Extension the retired mint tool used. |

Same addresses on Base + Sepolia (not yet wired; PND web is mainnet-only).
Addresses live in `packages/addresses`; ABIs in `packages/abi`
(`muriProtocol.ts`, `muriProtocolManifoldExtension.ts`, `manifoldCreatorCore.ts`).

## What PND does

### 1. Read / surface (works for every MURI token)

`MURIProtocol` is a **fixed shared contract**, so it's indexed in Ponder (per
the discovery-vs-scanning rule in `AGENTS.md`), not the worker long tail.

- Subscription + handlers: `apps/indexer/ponder.config.ts`,
  `apps/indexer/src/MURI.ts` → `ponder_v1.muri_tokens` + `muri_contracts`.
  Each data-changing event reads `getArtwork` once to keep URI counts
  authoritative (the `TokenDataInitialized` event carries no count). These are
  the only chain reads, and they're bounded to MURI events.
- Web reads (pure Postgres, no RPC): `getMuriToken`, `getMuriUriCounts`, and
  the `muri` join in `getTokenDetail`/`getArtistTokens` (`apps/web/src/lib/reads.ts`).
  Reads degrade gracefully if `muri_tokens` doesn't exist yet (indexer redeploy
  may lag the web deploy).
- UI: `components/token/MuriBadge.tsx` (token-page section + gallery-tile badge).

### 2. Mint (retired)

PND had a mint tool at `/muri` that created new MURI tokens on an artist's
Manifold contract. It was retired on December 31, 2026, and `/muri` redirects to
`/preserve`. Tokens minted through it are unaffected and still show the badge.
The code is in the history before that date.

## Verification

- The `getArtwork` ABI + `TokenDataInitialized` topic were checked against live
  mainnet MURI tokens.

## Not done yet

- Indexer redeploy to create + backfill `muri_tokens` (lights up the badges).
- Base support (PND web/worker/indexer are mainnet-only).
