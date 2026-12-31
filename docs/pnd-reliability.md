# PND reliability: record and decisions

Branch `claude/pnd-reliability`, based on `4e00fe4` (main, #460). PR #467,
released 2026-12-31: worker first, then web.

## How it works now

| Kind of data | Source | When the database is slow or down |
| --- | --- | --- |
| Artwork, title, artist | Postgres, with a last good copy (`apps/web/src/lib/display-copies.ts`) | The copy is shown |
| Bids, owners and actions on a work or auction page | Always read live, each section with a deadline | Hidden, with a retry |
| Prices on the home, directory and artist pages | Stored with the page, normally a minute or two old | Hidden once five minutes old |
| Provenance not yet indexed | Archive node, only when someone opens the panel | Retry in the panel |
| Token metadata | One writer: `packages/token-metadata/src/store.ts` | An outage is recorded as an attempt, never as an answer |
| /works, /artists | Pages stored by the worker, rebuilt only when a source table changed | Copy, or the live query if the pages are missing |

Two rules hold this together. A provider failure is never stored as an answer.
Nothing a wallet acts on comes from a copy.

Copies live in Netlify Blobs in production and in `.next/cache` elsewhere. They
survive production deploys. A copy older than 30 days is not used.

Blobs reads are eventually consistent, the library's default. A new copy took a few
seconds to become visible on the preview, so the first few visitors to a page
nobody has stored yet each wait for the database. Strong reads would avoid that
at the cost of a slower read for everyone.

## Decisions

- No queue for provenance and no publishing pipeline. On demand reads and one
  small store cover the need.
- The web app stays on Netlify for now. See "Hosting".
- The auction column probe is gone. On a database error it treated a V2 house
  as V1, which selects the wrong bid contract interface.
- `@netlify/blobs` is pinned to 8.2.0. Later majors bring in ten OpenTelemetry
  packages and disturb the wallet library versions.

## Measurements

Production build, copy of the public tables, one machine, single cold runs, ms
until the artwork is in the HTML. "Far" is a simulated 100 ms round trip to the
database (Ohio to Amsterdam), "near" is 10 ms.

| Page | main, far | branch, far | main, near | branch, near |
| --- | --- | --- | --- | --- |
| /works | 2908 | 693 | 2555 | 303 |
| /artists | 1033 | 503 | 536 | 123 |
| /auctions | 807 | 548 | 178 | 157 |
| Artist | 976 | 1015 | 507 | 514 |
| Work 51974 | 2374 | 255 | 364 | 105 |
| Work 50001 | 4785 | 235 | 478 | 32 |

Database trips for a work page: 58 to 70 on main, 19 to 21 here. The artist page
is not faster on a cold visit. Repeat visits are.

On the PR preview, against the production database, a stored page answers in
0.2 to 0.35 s. Requests that start a new Netlify function take about 3 s, on every
route. This branch does not change that.

## Checks

- `apps/web/scripts/check-outages.mjs`: real Chrome, production build, database
  dropped and frozen, upstreams hanging, restarts, recovery. 12 of 12.
- `check-media-recovery.cjs` 6 of 6, `check-cold-start.cjs` and `check-cache-writes.cjs` 1 of 1.
- Lint, typecheck, unit tests, web build.
- Directory results match the live query for every platform, sort and page.
- `browse.test.ts` with `TEST_BROWSE_DB=1` fails one query plan assertion on the
  lab copy. Unmodified main fails it the same way.

Not demonstrated: 99.9% over 14 days, p95 under 2 s for real visitors, an outage
on a real deployment, mint pages with a live RPC, or a costed Railway trial.

The author reviewed the full diff a second time and fixed five defects. Nobody
else has reviewed it.

## Release order

1. Worker first. It applies migrations 034 and 035 when it starts, then fills the
   directory pages (about 23 s in the lab).
2. Web second. A production build fails if either migration is missing.
3. Watch `[display] source unavailable` and `[display] store unavailable` in the
   function logs.

Rollback: the previous web build works on the migrated database. If the worker
is rolled back, also run `UPDATE works_directory_state SET totals = NULL`, so the
web app goes back to the live query instead of trusting pages nobody refreshes.

## Hosting

Moving the web functions next to the database helps every page, but the read
shape was the larger cost: a work page is faster here at 100 ms than on main at
10 ms. The next step is to try the function region nearer the database. A move of the web app
to Railway has not been tried or priced.

## CDN copies of the list pages

`/`, `/works`, `/artists` and `/auctions` are served by Netlify's CDN for 60 s,
then refreshed behind the visitor. The worker's `warm-pages` task asks for them
every minute, because traffic is too light to keep them fresh on its own. A bid
or settlement made on PND drops the copies at once. During an outage the CDN can
hold a page that says so for up to a minute after recovery.

Prices on these pages can be a few minutes behind. Work and auction pages are not
cached and stay live.
