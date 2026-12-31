# PND v2 — Agent / contributor onboarding

Read this before writing code. It captures the things that have burned
people who reconstructed the architecture from stale docs or a stale
local env. `ARCHITECTURE.md` is the accurate deep-dive; this is the
skimmable map + the traps.

For product decisions and site reviews, start with the
[PND decision guide](docs/pnd-product-guide.md). It connects the artist's
choices to the design of Studio, public pages and independent sites.

## Interface copy

Default to no copy. Add a sentence only if you can name the decision it
helps or the mistake it prevents, at that step.

Always state, before the button that causes it:

- what someone pays, as the total their wallet will ask for
- what a permission allows, in full
- what can't be undone
- how many signatures, when it's more than one

Never:

- repeat a heading, label, button or status in a sentence
- explain how Ethereum, a wallet or an indexer works
- show function names, basis points, roots or contract file names
- reassure ("usually clears in a moment", "no refresh needed")
- describe a limit the person hasn't hit
- offer a field or step that can't work on this network

Fix the interaction before explaining it. Calculate the number, choose the
safer default, or hide the step. Keep essential labels, accessible names
and recovery steps.

States:

- Empty: one line, plus an action if there is one. No header help.
- Error: what happened and the next step. Use `formatWriteError`.
- Partial success: what finished, what didn't, and a button that resumes.
  Never report success while anything is unfinished.

Every claim about fees, permissions or permanence must match the deployed
contract. Link the contract line in the PR.

Fix repeated copy in the shared component, not the page.

Review the whole flow before shipping, and check that each claim is true at
the step where it appears.

## Monorepo layout

```
apps/web      Next.js. Reads Postgres ONLY. Never scans the chain for
              storable data. The only live-chain reads are the ~6 fns in
              src/lib/onchain.ts (active bids, current owner, live SR/TL
              auction maps). Everything else is a Postgres SELECT.
apps/worker   Node. Owns ALL per-token chain scanning + enrichment.
              Writes the public-schema tables web reads: artist_tokens,
              token_owners, token_transfers, token_metadata,
              token_1155_stats, token_1155_mints, contract_identity,
              ens_identities, worker_cursors/iterations, and
              works_directory (the stored /works list that search reads;
              web falls back to the live query when it is missing or stale).
apps/indexer  Ponder. DISCOVERY ONLY for the long tail (which artist
              deployed which contract): mint_creators, tl_creators,
              fnd_collections — plus fully-indexed fixed contracts
              (pnd_*, fnd_*, srv2_artist_tokens, catalog_*). Writes the
              schema named by INDEXER_SCHEMA (currently ponder_v5, see
              "Production database" below, never hardcode a schema name).
```

`git log` shows the v2 rebuild that established this split: PR #69
("v2 rebuild: web reads from Postgres, worker owns all chain scanning",
commit `3aa1636`). That PR renamed the old top-level `ponder/` directory
to `apps/indexer/`.

## The load-bearing rule: discovery (Ponder) vs token-scanning (worker)

This split is a deliberate cost decision, not an accident.

- **Ponder** can subscribe to a fixed, small set of contracts and index
  them forever. It is *bad* at the long tail — there are thousands of
  artist-deployed Manifold/Mint/TL clones and Ponder can't watch
  thousands of addresses.
- **The worker** scans the long tail incrementally, gated on the
  `known_artists` view (the spend ceiling — only ~155 addresses that
  took an on-chain ecosystem action get scanned).

**Do NOT move per-token / per-clone indexing into Ponder.** Full
token-indexing in Ponder is exactly the unbounded backfill the rebuild
removed on purpose. To add or extend per-artist platform indexing,
**extend the worker scanner** (`apps/worker/src/tasks/scan-*.ts` +
`apps/worker/src/scanners/*`), writing `public.artist_tokens` gated on
`isKnownArtist`. Only add a contract to Ponder when it's a fixed,
shared contract you want indexed for everyone. See
`docs/adding-a-platform.md`.

### Platforms PND currently indexes

Surfaced to artists in the Catalog import flow (the "PND's sources"
tooltip on `/studio/[address]/catalog`) and in the refresh button on
the same studio page (`RefreshButton`); `/catalog/[address]` is the
read-only public record. Adding a platform → bump all three.

- **Foundation** — `apps/worker/src/tasks/scan-fnd-collections.ts` for
  artist-deployed FND collections, plus the shared `FoundationNFT` 1/1
  contract subscription in `apps/indexer/ponder.config.ts`
  (`fnd_artist_tokens`).
- **Manifold** — `apps/worker/src/tasks/scan-manifold.ts`
  (+ `apps/worker/src/scanners/manifold.ts`).
- **Mint** — `apps/worker/src/tasks/scan-mint-clones.ts`.
- **SuperRare** — V2 shared `SuperRareNFT` contract subscription in
  `apps/indexer/ponder.config.ts` (`srv2_artist_tokens`).
- **Transient Labs** — `apps/worker/src/tasks/scan-tl-clones.ts`.

The canonical list for the web app lives in
`apps/web/src/lib/indexed-platforms.ts`. Keep that file, the worker
scanners, and the Ponder config in sync when you add a platform.

### MURI (preservation overlay, NOT a mint platform)

MURI is the onchain media-permanence protocol PND shows badges for. It is a **fixed shared singleton**
(`0x0000000000C2A0B63ab4aA971B08B905E5875b01`), so it's indexed in Ponder
(`MURIProtocol` subscription in `ponder.config.ts`, handlers in
`apps/indexer/src/MURI.ts` → `muri_tokens` + `muri_contracts`), not the
worker. It is deliberately NOT in `indexed-platforms.ts` — it's a
preservation overlay on top of other platforms' tokens, not a mint source.
Full notes: `docs/muri-integration.md`.

## Production database

- **Prod = the `maglev` Railway DB** (`maglev.proxy.rlwy.net`). Schemas on
  maglev today: `public` + `ponder_sync` + `ponder_v1` + `ponder_v2` +
  `ponder_v3` + `ponder_v4` + `ponder_v5`. Production targets
  **`INDEXER_SCHEMA=ponder_v5`** on maglev, mainnet only. Railway project
  `pnd-v2` runs Postgres, worker, indexer-v5, and the live indexer-v4 rollback.
  Never redeploy V4 from post-rebind main. Check deployed health and
  `public.known_artists` before assuming a cutover or rollback has completed.
- `apps/web/.env.local` should point at maglev with `INDEXER_SCHEMA=ponder_v5`.
- **`ponder_v1` is dead.** It stopped receiving new blocks around
  2026-07-15 (`_ponder_checkpoint.latest_checkpoint` decodes to block
  25535538) when the indexer cut over to `ponder_v2`. It is kept only for
  forensic comparison, never point `INDEXER_SCHEMA` at it. Netlify's
  production context carried a stale `INDEXER_SCHEMA=ponder_v1` override
  for weeks after this cutover with no error, silently serving frozen
  auction/house/sale data. That incident is why `INDEXER_SCHEMA` now has a
  single source of truth (`apps/web/src/lib/indexer-schema.ts`), a
  freshness check (`GET /api/health/indexer`, also a banner in
  `/studio/[address]` when the schema is over an hour stale), and a build
  guard (`scripts/check-indexer-schema.mjs`, wired as the first step of
  `apps/web`'s build script) that fails the Netlify build outright if the
  configured schema does not exist or has not been written to in the last
  6 hours.
- **`ponder_v2` is kept as a rollback schema**, not deleted, until the old
  `indexer` Railway service (the one writing `ponder_v2`) is retired.
  Do not point new work at it.
- **Bumping the schema again:** a schema-changing indexer release bumps
  the version (see the Surface V2
  primitive rebind runbook in `docs/ponder-schema-cutover.md`), and the version
  must be flipped in Netlify's production context specifically (not just
  local `.env.local`) and on the Railway worker service (its scanners and
  drift check read `INDEXER_SCHEMA` tables too), each followed by a
  redeploy. Confirm the flip actually
  applied by hitting `/api/health/indexer` on the deployed site, do not
  assume the env var took effect from the Netlify UI alone.
- **Railway indexer deploys are manual**, not on a git push trigger:
  `railway up --service <name>` from the repo root. Each service's build
  and start commands come from its own `RAILPACK_*_CMD` variables, set in
  the Railway service settings, not from a committed config file. The
  `pnd-v2` Railway project also has an unrelated stray project called
  `wholesome-creation` whose builds fail; it is not part of this system
  and must not be confused with `pnd-v2`.
- **After any fresh schema replay** (a new `ponder_vN` schema built from
  genesis), verify row parity against the previous schema table by table
  before flipping `INDEXER_SCHEMA` to it. Also check
  `ponder_sync.factory_addresses` row counts per `factory_id` against the
  matching source table (`pnd_houses`, `collections`, `minters`): a fresh
  replay can land with a decayed watch set (Ponder indexing a clone's
  creation event but never adding the clone to `factory_addresses`), which
  silently drops every per-clone subscription for the missing addresses.
  `scripts/indexer-parity.mjs` (`pnpm indexer:parity --from ponder_vN
  --to ponder_vM`, read-only) runs both checks in one command; run it
  before cutover. `apps/worker/src/tasks/ponder-drift-check.ts` runs the
  watch-set check hourly and fails its iteration on drift; it only writes
  the missing rows with `PONDER_DRIFT_REPAIR=1`, and even then the fix is
  partial (Ponder reads them at restart and never replays past events),
  so a decayed watch set means another fresh replay.
- **Dead stack, do not trust:** an OLD `switchback` Railway DB had its own
  `ponder_v2`/`ponder_v3` schemas and `lazy_*` public tables. That is the
  pre-rebuild stack and is unrelated to maglev's `ponder_v2`/`ponder_v3`
  above. maglev has no `lazy_*` tables. If your local env points anywhere
  but maglev, you will reconstruct the architecture wrong, this exact
  mistake cost a prior session hours.

## STALE TRAP: untracked `ponder/` directory

There may be a leftover **untracked** `ponder/` directory in the working
tree (pre-rename: it holds only `generated/`, `node_modules/`,
`ponder-env.d.ts`). It is **NOT tracked on `main`** — `git ls-files
ponder/` is empty; `git status` shows it untracked. It misled a prior
session into believing Ponder wasn't on `main`. The real indexer is
`apps/indexer/`. `/ponder/` is now gitignored so it can't be
accidentally staged; delete the directory if you see it.

## Worker RPC

`apps/worker/src/rpc.ts` + `apps/worker/src/throttle.ts`:

- Multi-provider viem `fallback`, free public RPCs first:
  publicnode → tenderly → llamarpc → drpc → **Alchemy (last-resort backstop)**.
  publicnode now 403s *archive* `eth_getLogs` ("Archive requests require a
  personal token"), so Tenderly's public gateway sits right behind it to serve
  the worker's historical log scans for free before anything reaches paid
  Alchemy. `ankr` was dropped — `rpc.ankr.com/eth` is now fully key-gated
  (even `eth_call` returns -32000 without a key).
- A single **global throttle** (`throttleRpc()`) paces ALL tasks at
  ~2 req/s (`RPC_DELAY_MS=500`). One global limiter because drpc's free
  tier rate-limits at the account level.
- `eth_getLogs` ranges are chunked (worker bounds scan windows per task).
- **Quirk:** the drpc URL is currently stored under the env var
  `ALCHEMY_MAINNET_URL` (legacy naming — see the comment in `rpc.ts`).
  A real Alchemy key goes in `ALCHEMY_API_KEY` and is the paid backstop;
  it's also used for the trace-only client (trace_filter isn't served by
  the free public RPCs).

## Migrations

- `db/migrations/*.sql`, applied by `db/migrate.mjs`. The worker runs it when
  it starts, so deploying the worker applies pending migrations.
  `pnpm db:migrate` runs the same thing by hand.
- A failed migration stops the new worker before its health check, so Railway
  keeps the previous deploy running. Keep each migration well under the
  30-second health check, and run longer ones by hand first.
- Tracked in `public._migrations` (one row per applied filename). The
  runner globs `*.sql`, sorts, and applies any not already recorded — so
  a gap gets filled on the next run regardless of numeric order.
- **Prod tracking is in sync** (checked 2026-11-25): maglev `_migrations`
  records `001` through `031` with no gaps (2026-11-26). The earlier missing-`016` drift
  was reconciled.

## Deploy topology

- **web → Netlify** (build config in `netlify.toml`, built from repo root
  so pnpm resolves the `@pin/*` workspace packages). Production deploys
  from `main`; the site is pnd.fyi.
- **worker + indexer + Postgres → Railway** (each app has a `railway.json`).
- NOTE / uncertain: `README.md` claims "No Netlify... one Railway
  project," but `netlify.toml`, `apps/web/.netlify/`, and `DEPLOYMENT.md`
  all show the web app on Netlify. The Netlify config is the live one;
  the all-Railway README line is aspirational/stale. `apps/web/railway.json`
  is vestigial: the Railway `web` service was deleted 2026-11-26. Treat netlify.toml as
  authoritative for where web actually deploys.

## Don't revive the pre-rebuild branches

These local/remote branches predate the rebuild and target the deleted
`ponder/` path or the removed web-side `lazy_*` scanning model. They will
never cleanly merge into `main`; don't revive or build on them:
`mint-into-ponder`, `srv2-into-ponder`, `tl-into-ponder`,
`mint-protocol-platform`, `ponder-srv2-tl-*`, `ponder-tl-srv2-*`,
`rpc-public-fallback`. (`tl-into-ponder` and `rpc-public-fallback` have
WIP stashes attached — leave those alone.)

## PND Surface System (native protocol)

PND's artist-owned ERC721 protocol is distinct from the external platforms
PND indexes. **Start at `docs/reference/_pages/surface/overview.md` and
`docs/reference/_pages/surface/guides/surface-v2.md`** for current behavior.
`docs/pnd-surface-system.md` and `docs/pnd-surface-contracts-plan.md` are
historical V1 design plans, not current architecture or deployment status.

- **V1**, `contracts/src/surface/`: immutable mainnet clones, sequential or
  pooled. The thin token owns renderer/minter authorization, supply, royalty,
  and seeds; economics live in minters, presentation in renderers. No core
  graph/path, MintRecord/MintMark, work config, or hook slot remains
- **Current V2**, `contracts/src/surface/v2/`: the `Surface` token,
  `FixedPriceSale`, `AllowlistGate`, two `CloneFactory` instances, and
  `Launcher`. Sequential ids, stored seeds, one minter, owner-only settings.
  No admin set, creator roster, supplied/external seed, individual locks, or
  `seal`; renouncing ownership is the token's permanence mechanism. The sale
  has a constant 5% referral. Use `surfaceTokenV2Abi`, not the frozen
  `surfaceV2Abi` from the superseded September rehearsal
- Network records: `contracts/deployments.mainnet.json` and
  `contracts/deployments.sepolia.json`. Current V2 deployed on mainnet
  October 30, 2026 (factory block 26308156; record committed November 12).
  Both clone factories landed paused; read their live state before launching.
  The September Sepolia V2 design is superseded by `docs/pnd-surface-v2-design.md`
- Current rendering convention: `docs/reference/_pages/surface/reference/injection-convention.md`.
  The injection-format version is independent of the collection version
- Public docs are generated from `docs/reference/_pages/`, `_prose/`,
  checked-in `packages/abi` exports, and deployment records. After updating
  these inputs, run `pnpm generate:docs` and commit the generated reference,
  web content/sidebar, search, public ABIs, manifest, and `llms.txt` together.
  Editing Solidity or an internal design plan alone does not update `/docs`

## See also

- `docs/pnd-surface-prelaunch.md` — the post-deploy → launch runbook:
  ordered checklist (addresses, source verification, discovery indexing,
  launch collection, mint surfaces, pre-announce audit) with a
  ready-to-paste kickoff prompt per item.
- `docs/pnd-surface-post-deploy.md` — everything deliberately deferred
  past the Surface system's launch (capture tooling, MURI adapter,
  additive minter/hook modules), so it doesn't get forgotten.
- `docs/pnd-tbd.md` — TBD: fund a future artwork with an early
  mint, a stream to the artist and an exit. Standalone ERC721 in
  `contracts/src/tbd/`, no Surface dependency. Projects are minimal proxy
  clones created through `TBDFactory`, whose owner can replace the
  implementation for new projects only. Spec in issue #448; not deployed,
  not audited. Reviewer brief: `docs/pnd-tbd-audit-brief.md`.
- `docs/pnd-editions-README.md` — PND Editions: overview, file map, dev/test/
  deploy, verification status (entry point; links the design plan, interface
  spec, integration runbook, and e2e harness).
- `ARCHITECTURE.md` — the accurate, current deep-dive (two-program model,
  known_artists, RPC strategy). Trust this one.
- `apps/indexer/ponder.config.ts` — the indexed/discovery-only contract list.
- `apps/worker/src/scheduler.ts` + `tasks/` — the scan heartbeat.
- `apps/web/src/lib/reads.ts` + `onchain.ts` — the web data-fetch contract.
- `CONTINUATION.md`, `CUTOVER.md`, `PLAN.md` — historical; see their banners.
