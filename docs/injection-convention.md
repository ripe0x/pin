# Token context injection convention (v1)

> **Historical design notes.** The injection format version is independent of the Surface contract version. For the current rendering convention and V1/V2 seed differences, use the [published injection reference](reference/surface/reference/injection-convention.md) and [V2 seed guide](reference/surface/guides/surface-v2.md#seed-and-reads). The stock generative templates referenced below have been removed from the current V2 source tree; provide a renderer for the current token ABI.

How a generative work's code receives its token context, onchain and off.
This is the load-bearing parity contract of the collection system: any
onchain renderer that follows it, the studio previewer, the mint surface,
and the artist-site embed MUST inject the identical object, so a preview is
the render.

This document is the spec. The reference implementation is the parity
render library, `apps/web/src/lib/collection-render/` (its `build.test.ts`
pins the injection line byte for byte); `templates/artist-page/lib/collection-render/`
is a vendored copy of it. PND's own onchain reference renderers
(`GenerativeRenderer`, then the `ScriptyRenderer` template) are removed
from the repo (v2 design doc section 5: the artist brings a renderer), so
mentions of them below are historical.

## The context object

Injected as a plain script, before dependencies and before the artist's
code:

```js
window.tokenData = {
  hash: "0x…",        // 32-byte tokenSeed as 0x-prefixed hex (64 chars)
  tokenId: "123",     // decimal string
  collection: "0x…",  // checksum-agnostic lowercase hex address
  chainId: 1,
  version: 1,         // == the renderer's injectionVersion
  context: "token"    // why this document is being rendered; see below
};
```

`hash` and `tokenId` deliberately match Art Blocks' `tokenData` shape, so
existing AB-style sketches run unmodified. Everything else is additive.
Code SHOULD read only documented fields and tolerate additions.

## Execution context

`context` tells the work's code why the document was rendered:

- `"token"` — the canonical render of a real token (`tokenURI`, and any
  offchain parity render of a minted token). The determinism rules below
  apply in full; a missing/unknown context MUST be treated as `"token"`.
- `"preview"` — an exploratory what-if render from a throwaway seed
  (`previewURI` onchain, test seeds in the studio, a mint page's
  pre-mint explore). Composition MUST be exactly what the same seed would
  produce as a token — a preview that lies is a bug — but presentation MAY
  adapt (e.g. skip a long intro).
- `"capture"` — an offchain headless render for a static image (thumbnail,
  OG). Code MAY jump straight to the canonical still (skip animation), and
  MUST settle on it deterministically.

Previews are also an onchain capability: renderers that can render
faithfully from `(tokenId, seed)` alone implement the OPTIONAL
`IPreviewRenderer.previewURI(collection, tokenId, seed)` extension (the
removed ScriptyRenderer template did; a bespoke `IRenderer` — a Solidity SVG
work, Homage's renderer — implements it directly when its art is a pure
function of the seed). Renderers whose output depends on state a preview
cannot fake (sibling tokens, companion contracts, hook-recorded
mint-time data) simply don't implement it; detection is a try/catch
eth_call. A preview document MUST inject `context: "preview"`, and
preview metadata carries no provenance attributes — a preview is not a
token.

## Determinism rules for `pure` works


forever, anywhere.

1. All randomness derives from `tokenData.hash` through a seeded PRNG.
   Never `Math.random()` unseeded, never `crypto.getRandomValues`.
2. No time: no `Date`, no `performance.now()` affecting output.
   Animation MAY use frame counters; the canonical still is frame-defined.
3. No network: no fetch, no XHR, no websockets, no external assets.
   Everything renders from the injected context + bundled dependencies.
4. Resolution independence: identical composition at any canvas size or
   pixel density.
5. Interaction MAY exist for exploration, but the parameter-free render
   is the canonical artwork.

## Chain-live and external-live works


Convention: read through any EIP-1193 provider the host page exposes as
`window.ethereum`, else fall back to a public RPC of the viewer's choice;
never hardcode a single provider as load-bearing. The work MUST render a
coherent fallback state when no provider is reachable. Declared reads
belong in the work's render parameters (published by its renderer; the
removed shared registry called them `WorkConfig.renderParams`) so tooling
and archives know what a faithful render requires.


honest about that fragility: the archival form of any live work is
"code plus inputs at time T".

## Onchain assembly (scripty-style renderers)

The document shape a renderer that assembles the work onchain through
ScriptyBuilderV2 emits, and that the parity library builds offchain (the
removed ScriptyRenderer template was the onchain reference).

Body tag order in the assembled HTML:

1. dependencies (the work's `deps`, each per its `CodeKind`).
   Dependencies are libraries: they MUST NOT read `tokenData`.
2. the context injection tag (inline `tagContent`, exactly the object
   above)
3. the artist's code (the work's `code`, each per its `CodeKind`)
4. gunzip helper (plain script, from onchain storage), LAST, present
   only when any tag is gzipped. The helper decompresses at its own
   parse time by scanning the gzip tags that PRECEDE it and replacing
   each with an executing script tag in document order; placed earlier
   it would find nothing. Gzipped tags do not execute at parse time, so
   execution order remains: deps, then (already-parsed) context, then
   code, with libraries like p5 auto-starting off the late load.

The document is emitted by ScriptyBuilderV2 (`getEncodedHTMLString`) and
returned as `data:text/html;base64,…` in the metadata `animation_url`.

## Offchain parity implementations

The studio previewer, mint surface, and artist-page embed build the same
document (or an equivalent iframe srcdoc) and MUST:

- inject byte-identical `window.tokenData` (field order irrelevant,
  values identical; `hash` lowercase hex),
- load the same dependency bytes (from chain, or verified against the
  onchain hashes),
- never inject additional globals the onchain render lacks, except a
  provider for chain-live works.

Test seeds in the studio are ordinary `tokenData` objects with
synthetic `hash` values and `context: "preview"`; nothing else may
differ. Offchain renders of real minted tokens inject
`context: "token"`; headless capture tooling injects
`context: "capture"`.

## Versioning

The work's `injectionVersion` pins which revision of this document a
work was authored against; the renderer echoes it as
`tokenData.version`. Additive changes bump the minor conventions here
without a version bump; breaking changes (renamed fields, changed
ordering) require a new version and a new renderer, never a mutation of
this one.

## Seed derivation (the protocol standard)

Every token's canonical entropy is stored once, at mint, on the collection
core, and read via `tokenSeed(tokenId)`:

```solidity
// Surface v1 (SurfaceCore)
seed = keccak256(abi.encode(block.prevrandao, collectionAddress, tokenId, mintIndex))
// Surface v2 (contracts/src/surface/v2/Surface.sol: ids are mint order, no pooled re-mint)
seed = keccak256(abi.encode(block.prevrandao, collectionAddress, tokenId))
```

Each input earns its place: `prevrandao` gives block-level freshness;
`collectionAddress` prevents cross-collection reuse; `tokenId` + `mintIndex`
give per-token and per-instance uniqueness (the index is what re-rolls a
pooled re-mint of the same id; v2 has no pooled mode, so it drops it).
Either way, offchain renderers read the stored value through
`tokenSeed(tokenId)` and never re-derive it. The recipient is deliberately NOT mixed in:
it adds no unpredictability and would bake a minter-identity opinion into
every work.

Properties renderers and archives can rely on:

- **Canonical and renderer-independent**: the seed is a fixed fact of the
  token, derived once in the core — never re-derived by renderers, so
  swapping renderers can never change a token's entropy
- **Pre-mint simulatable**: like all same-block entropy (Art Blocks
  included), the seed can be computed by simulating the mint before sending
  it. Acceptable unpredictability for art; disqualifying for lotteries.
  The sharp version of this: a contract can mint, read its own seed in the
  same transaction, and revert unless it likes the outcome — rarity sniping
  for the cost of gas. For most work this changes nothing (whoever grinds
  still pays list price for a real token). A drop where rarity variance
  carries serious money can close it with a mint hook — an EOA-only gate,
  or a commit-reveal minter module — and that choice belongs to the work,
  not the core
- **The substrate, not the ceiling**: an algorithm wanting different seed
  semantics derives its own value from the canonical seed (any pure function
  of it), or records extra mint-time materials (block, recipient, pooled
  order) with a one-line mint hook and reads them in a custom renderer —
  the cost lands only on works that opt in
