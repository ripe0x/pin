# PND site review · December 20, 2026

**Keep the art first. Change what happens when an artist asks the site about their own work.** A collector can open [Departure](https://pnd.fyi/0x5f7a68f0549464dd524ab5670f6d83c26f2d48a0/79), see the reserve, follow the escrow contract and understand what the seller receives. Enter the featured artist's address in [Studio](https://pnd.fyi/studio) and the resulting contract map leaves out the token contract for that very work.

I'd keep the gallery, artist notes and browsing tools. They give artists a reason to send collectors here. I'd cut the dependency grade, the simulated site switch and the suggestion that an automatically assembled page reflects an artist's choices. All three ask people to trust PND's interpretation where the underlying evidence would be more useful.

The [decision guide](pnd-product-guide.md) asks what someone can actually do and what they can take with them. I'd prioritize the following changes in order.

## 1. Replace the dependency grade with things the artist can check

I followed the homepage artist through Studio's **Find your artwork** form. I repeated the lookup for ripe0x.eth.

| Public wallet | Indexed works on artist page | Tokens in report inventory | Records counted under metadata in report | Onchain catalog |
| --- | ---: | ---: | ---: | --- |
| [b888b.eth](https://pnd.fyi/artist/0xfc8f57a04f4df6f167599162bf5fdaa098ac18cc) | 139 | [29](https://pnd.fyi/dependency/0xfc8f57a04f4df6f167599162bf5fdaa098ac18cc) | 139 | [Empty](https://pnd.fyi/catalog/0xfc8f57a04f4df6f167599162bf5fdaa098ac18cc) |
| [ripe0x.eth](https://pnd.fyi/artist/0xcb43078c32423f5348cab5885911c3b5fae217f9) | 2,402 | [4,209](https://pnd.fyi/dependency/0xcb43078c32423f5348cab5885911c3b5fae217f9) | 4,211 | [23 contract entries](https://pnd.fyi/catalog/0xcb43078c32423f5348cab5885911c3b5fae217f9) |

The sets serve different purposes. A contract entry can cover many works. The gallery excludes burned tokens. The [report inventory](../apps/web/src/lib/artist-inventory.ts) combines selected platforms with Foundation index data, while the [media checks](../apps/web/src/lib/dependency-check.ts) read a broader set. I haven't reconciled every token. The artist gets no way to investigate the difference.

Both reports said **Higher dependency**. The [classifier](../apps/web/src/lib/contract-classifier.ts) treats a platform match with an unverified deployer as “Shared creator contract.” [LESS](https://etherscan.io/address/0x008b66385ed2346e6895031e250b2ac8dc14605c) and [Happy Zorbs](https://etherscan.io/address/0x3351d7243688dc71c5e3548e839d2a8d58fe10a4) both got that label. Both contracts returned ripe0x.eth's address from `owner()`. That establishes the reported owner, leaving mint authority, hosting and other dependencies to check separately. In the other direction, the classifier labels a contract found only in Catalog as artist-owned. The [catalog itself](https://pnd.fyi/catalog) explains why a declaration can't establish ownership.

The grade uses the fraction of inventoried tokens classified as artist-owned. Give an artist a self-operated auction site and a second copy of every file and their grade can stay exactly the same.

**Keep the lookup.** Return the actual works, including a way to find missing ones. For each, separate known control, where the media comes from, what PND could retrieve, and what the artist can do next. Mark uncertainties. A good first test is whether the featured artist can find *Departure*, identify the auction and check the original media from the report.

## 2. Stop telling artists their art is safe before they know it is

The report recommends [Preserve](https://pnd.fyi/preserve) for any nonempty inventory. b888b.eth's report showed three Manifold creator contracts and an auction house. The link dropped the wallet and opened a Foundation tool. The [discovery code](../apps/web/src/lib/onchain-discovery.ts) takes IPFS references from Foundation metadata and images. A separate animation file can be left out.

The [pinning flow](../apps/web/src/app/preserve/page.tsx) counts a queued request as pinned. [Pinata](../apps/web/src/lib/pinning/pinata.ts) returns queued for an accepted request. The completion screen can offer to record those pins and say “Your art is preserved” even when a retry button is visible. The report also calls inline data [fully retrievable](../apps/web/src/components/dependency/PreservationCard.tsx) from its URL format alone. For a generative work, a working thumbnail can conceal a missing program.

**Give the artist a file list they can keep.** Separate metadata, image, playable work and external dependencies. Show what was requested, confirmed, failed or left unchecked, with the provider and time. Offer a relevant action for each. A pin still depends on someone maintaining a copy. [IPFS explains that distinction.](https://docs.ipfs.tech/concepts/persistence/)

## 3. Say who chose the work

On ripe0x.eth's public page, all five “Selected works” were Shapes or Shape Packs. [The page builder](../apps/web/src/lib/artist-presentation.ts) uses the first five indexed works when there's no signed selection. The [public route](../apps/web/src/app/artist/%5Baddress%5D/page.tsx) discards the publication flag. A visitor can't tell which happened. The same five works also determine which auctions appear in the [featured section](../apps/web/src/components/artist-page/Folio.tsx). *Departure* was open on its detail page while b888b.eth's visible Auctions section listed only *Strata*.

Give each decision its own name. Distinguish an automatic selection, a PND editorial choice and an artist-published page. Scope the auction heading or link to the complete list. Apply the same distinction to [Artist notes](../apps/web/src/lib/discovery-editorial.ts), which can include excerpts from token descriptions.

**Bring Catalog into this choice.** The editor changes a presentation stored by PND. Catalog publishes reusable references on Ethereum. The standalone file preserves a presentation. Let an artist see these options together before choosing. [Guides](https://pnd.fyi/guides) currently omits Catalog. Give a visitor to an existing catalog a way to explore the referenced work alongside the raw addresses.

## 4. Show what runs independently

The homepage's strongest explanation is “One auction on two sites.” Switching the [preview](../apps/web/src/components/discovery/Features.tsx) changes the presentation. Both links go to the same PND work page. The [Sites](https://pnd.fyi/sites) example also leads back to PND. In the [example editor](https://pnd.fyi/studio/page-editor?example=1), “Show auctions” was checked but the preview had no auction for *Departure*.

| Artist's goal | What actually does it |
| --- | --- |
| Choose a public presentation on PND | A signed [artist page](../apps/web/src/lib/artist-page-store.ts) stored by PND |
| Take a gallery elsewhere | The [HTML download](../apps/web/src/lib/gallery-export.ts) carries supported images and programs. Indexed work links lead back to PND for actions such as bidding. |
| Accept bids independently | The separately hosted [auction template](https://github.com/ripe0x/sovereign-artist-site) talks to the same auction house. |

Put those choices before the editor and setup steps. Replace the switch with one real example where someone can follow both links and match the auction house, lot and bid. A settled auction works too.

## 5. Give an artist with an idea a way in

The [collection entry](https://pnd.fyi/studio/create) assumes the artist already has a deployed renderer. Its guide opens the V2 developer reference. The [Studio wizard](../apps/web/src/components/studio/create/DeployStep.tsx) instead uses `createSurface`. With the [checked-in mainnet addresses](../packages/addresses/src/index.ts), that's V1. Its [sale step](../apps/web/src/components/studio/create/SharedFields.tsx) describes a 10% referral. The [V2 guide](https://pnd.fyi/docs/surface/guides/surface-v2) describes a 5% referral and a different launcher. Even a renderer that implements the right functions can read the wrong [collection state](reference/_pages/surface/guides/write-a-renderer.md).

Name the version and who receives proceeds before someone builds for it. Offer an example and a route to discuss custom work for artists who haven't written a renderer. That's the direction described in [PND at six months](https://x.com/ripe0x/status/2127261325382361318). The artist with a finished contract is already the best-equipped visitor.

Keep [Form of Solitude](https://pnd.fyi/mint/form-of-solitude) playable. On the homepage, pieces 2 and 3 shared an owner, as did 1 and 5. [Piece 4](https://pnd.fyi/mint/form-of-solitude/4) and [piece 6](https://pnd.fyi/mint/form-of-solitude/6) **had different owners** under the same explanation. That's a useful comparison if the page identifies which condition you're seeing and updates it after transfers. A collector could then see what moving a work changes.

## Things that don't make sense

- **“Leave platforms”** leads to [Delist](https://pnd.fyi/delist). Canceling a listing is a specific choice. Someone may keep using the platform. The single-transaction promise also conflicts with the [actual wallet-dependent choices](../apps/web/src/components/listings/BulkDelistPanel.tsx). Lead with reviewing listings and show the expected signatures once known.
- **“All collections”** leads to a [curated and recent list](../apps/web/src/app/collections/page.tsx) alongside much broader [Works](https://pnd.fyi/works) and [Artists](https://pnd.fyi/artists) indexes. Label the selection. Keep search and browsing for collectors, and spend the next round of work on helping an artist take one work all the way through Studio.

*Scope.* Reviewed public pages at pnd.fyi on desktop and selected paths at 390 px, plus source at `261f6c6e`. Public Ethereum reads at block 26,672,099 checked the two named contracts' owners and all six token owners. Counts and ownership can change. The pinning, signing and collection setup findings come from source. No wallet was connected, files pinned, sites deployed or transactions sent. Production overrides and actual payouts were outside this product review.
