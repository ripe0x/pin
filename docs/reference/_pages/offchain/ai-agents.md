---
title: AI agents
description: Where to start as an agent or integrator: the manifest, llms.txt, per-contract ABIs, and how to discover per-owner clones through each factory.
---

# AI agents

This page is the entry point for automated consumers of the PND onchain protocols: agents, indexers, bots, and retrieval pipelines. Everything below is a public read or a permissionless call; nothing needs an API key.

## Start here

| Surface | URL | What it is |
| --- | --- | --- |
| Protocol manifest | [`/protocol-manifest.json`](/protocol-manifest.json) | Shared-singleton addresses, ABI paths, and docs links, grouped by protocol |
| LLM orientation | [`/llms.txt`](/llms.txt) | A compact map of the whole reference, with absolute links |
| Contract ABIs | `/abis/<ContractName>.json` | One plain ABI array per contract |
| Docs search index | [`/docs-search-index.json`](/docs-search-index.json) | Every docs section as a retrievable record |
| Reference | `/docs` | This documentation, generated from the ABIs plus hand-written prose |

Read [ABIs and the protocol manifest](/docs/offchain/abis-and-manifest) for the full shape of each file.

## The clone model: why there's no fixed instance list

Surface and Auctions deploy per owner. Every artist collection is its own `Surface` clone from `SurfaceFactory`; every auction house is its own `SovereignAuctionHouse` clone from `SovereignAuctionHouseFactory`. There is no registry of "all instances" beyond each factory itself. Treat every clone address as a first-class contract and read its own state directly.

## Surface versions

The examples below use the V1 mainnet factory and ABI. V2 is a separate
sequential art core with its own factory, minter, and ABI names. Its
recorded deployment is Sepolia only; the mainnet manifest leaves its
singletons null. Do not substitute the V1 factory for a missing V2 address.
Use the [V2 guide](/docs/surface/guides/surface-v2) and
[version comparison](/docs/surface/overview#choose-the-right-version).
For either version, discover collections through its own `SurfaceCreated`
events and factory registry, then read `primaryMinter()` and `isMinter`
on the collection before choosing a mint endpoint.

## Discovering collections

The collection factory emits one event per deploy:

```solidity
event SurfaceCreated(address indexed owner, address indexed collection, address primaryMinter, IdMode idMode, string name, string symbol);
```

The `primaryMinter` field is the collection-to-minter binding: for a
`createSurface` deploy it is the canonical
[FixedPriceMinter](/docs/surface/contracts/fixed-price-minter) clone the factory
wired; on `createSurfaceCustom` and `createPooledSurface` it is whichever
primary the caller designated, or `address(0)` for none. Read it to know where a
collection's mint calls go, then follow the collection's own `PrimaryMinterSet`
event to stay current after a repoint. `name` and `symbol` come through on the
event too, so indexing a new collection needs no follow-up call.

```ts
import {createPublicClient, webSocket, parseAbiItem} from 'viem';
import {mainnet} from 'viem/chains';

const client = createPublicClient({chain: mainnet, transport: webSocket()});

client.watchEvent({
  address: '{{addr:surfaceFactory}}',
  event: parseAbiItem('event SurfaceCreated(address indexed owner, address indexed collection, address primaryMinter, uint8 idMode, string name, string symbol)'),
  onLogs: (logs) => {
    for (const log of logs) console.log('new collection', log.args.name, log.args.collection, 'by', log.args.owner, 'minter', log.args.primaryMinter);
  },
});
```

For a point-in-time list, read the factory arrays:

```bash
cast call {{addr:surfaceFactory}} "totalSurfaces()(uint256)" --rpc-url https://mainnet.gateway.tenderly.co
cast call {{addr:surfaceFactory}} "allSurfaces(uint256)(address)" 0 --rpc-url https://mainnet.gateway.tenderly.co
cast call {{addr:surfaceFactory}} "isSurface(address)(bool)" 0xSomeAddress --rpc-url https://mainnet.gateway.tenderly.co
```

`isSurface(address)` is the cheap way to confirm an address is a real collection from this factory before trusting anything it returns.

## Discovering auction houses

The auction factory works the same way, with one house per owner:

```solidity
event AuctionHouseCreated(address indexed owner, address indexed house, address feeRecipient, uint16 protocolFeeBps);
```

```bash
cast call {{addr:auctionHouseFactory}} "totalHouses()(uint256)" --rpc-url https://mainnet.gateway.tenderly.co
cast call {{addr:auctionHouseFactory}} "houseOf(address)(address)" 0xOwner --rpc-url https://mainnet.gateway.tenderly.co
cast call {{addr:auctionHouseFactory}} "isHouse(address)(bool)" 0xSomeAddress --rpc-url https://mainnet.gateway.tenderly.co
```

`predictHouseAddress(owner)` returns the deterministic clone address for an owner before they deploy.

## Reading a clone once you have its address

```bash
cast call <COLLECTION_ADDRESS> "totalSupply()(uint256)" --rpc-url https://mainnet.gateway.tenderly.co
cast call <MINTER_ADDRESS> "priceOf(address,uint256)(uint256)" 0x0000000000000000000000000000000000000000 1 --rpc-url https://mainnet.gateway.tenderly.co
cast call <AUCTION_HOUSE_ADDRESS> "getAuctionFor(address,uint256)(bool,uint256)" <COLLECTION_ADDRESS> 1 --rpc-url https://mainnet.gateway.tenderly.co
```

The price lives on the minter, not the token; get `<MINTER_ADDRESS>` from the
collection's `SurfaceCreated.primaryMinter`. Or via viem with the typed ABI:

```ts
import {createPublicClient, http} from 'viem';
import {mainnet} from 'viem/chains';
import {surfaceAbi} from '@pin/abi';

const client = createPublicClient({chain: mainnet, transport: http('https://mainnet.gateway.tenderly.co')});

const [cfg, minted] = await client.readContract({
  address: '<COLLECTION_ADDRESS>',
  abi: surfaceAbi,
  functionName: 'config',
});
```

## What to read next depends on what you're building

- Deploying a collection programmatically: [Deploy a collection](/docs/surface/guides/deploy-a-collection)
- Minting against a known collection: [Mint](/docs/surface/guides/mint)
- Watching mint activity: subscribe to `Minted` on the collection itself, documented on [Surface](/docs/surface/contracts/surface)
- Rendering a generative token identically to the onchain output: [Injection convention](/docs/surface/reference/injection-convention)
- Deploying and running an auction house: [Deploy an auction house](/docs/auctions/guides/deploy-an-auction-house) and [Run an auction](/docs/auctions/guides/run-an-auction)
- Watching auction activity: subscribe to `AuctionCreated`, `AuctionBid`, and `AuctionEnded` on the house, documented on [SovereignAuctionHouse](/docs/auctions/contracts/sovereign-auction-house)

## Deployment status

Catalog, the auction house factories, and Surface V1 have mainnet deployments recorded, with real addresses in `/protocol-manifest.json`. Two optional Surface render modules, `DefaultRenderer` and `RenderAssets`, are not deployed yet: their addresses are `null` in the manifest and placeholders in examples. Neither is on the deploy or mint path, so an agent never needs them. New Surface deploys pass the factory's reversible pause gate, so check `paused()` on `SurfaceFactory` before submitting a `createSurface` transaction.

Surface V2 has no mainnet deployment recorded. Its public ABI and contract reference are available even while its mainnet singleton addresses are null. A Sepolia deployment is not a mainnet availability claim.
