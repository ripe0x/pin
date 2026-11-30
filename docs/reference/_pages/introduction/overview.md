---
title: Overview
description: The onchain protocols PND ships for artists, and how this reference is organized.
---

# Overview

This is the API reference for the onchain protocols PND ships for artists. Each
protocol is a self-contained set of contracts with its own section below: an
overview, the concepts behind it, a per-contract reference, task-oriented
guides, and cross-cutting indexes of its functions, events, and errors.

The contracts are deployed once with no proxy admin and no upgrade path. Where a
protocol is deployed per artist (a collection, an auction house), each instance
is an immutable EIP-1167 clone from a shared factory, so what deploys is what
runs. Prices and fees are the values the contract holds; there is no separate
protocol charge beyond what each contract's reference documents.

## The protocols

- [Surface](/docs/surface/overview): artist-owned ERC721 collections. The current
  V2 system separates a sequential token, fixed-price sale, gate, clone factories,
  and launcher. The token has one minter and stores its seed at mint; owners
  renounce ownership for permanence. V1 also supports pooled collections and
  uses different authorization, configuration, and renderer-read shapes. Use the
  [version comparison](/docs/surface/overview#choose-the-right-version) and
  [V2 guide](/docs/surface/guides/surface-v2) before choosing an ABI
- [Auctions](/docs/auctions/overview): a per-owner onchain English-auction
  house for any ERC721, including a collection token. Reserve pricing, an
  anti-snipe time-buffer extension, pull-payment refunds, and a protocol fee
- [Catalog](/docs/catalog/overview): a general onchain artist registry, live on
  Ethereum mainnet. An address publishes pointers to its work (a contract, a
  token, or a token-id range); V1 Surface reads it for the creator half
  of collection attribution; current V2 has no token-side creator roster

## Status

Surface V1, the current Surface V2 primitives, Auctions, and Catalog have
Ethereum mainnet deployments recorded. See [Addresses](/docs/introduction/addresses)
and the [protocol manifest](/protocol-manifest.json).

V2 deployed on October 30, 2026; its record was committed on November 12.
The September V2 testnet implementation was superseded. V1 collections
retain their existing code. Read the relevant factory's live pause and
deprecation state before preparing a new deployment. See
[Surface deployment status](/docs/surface/overview#deployment-status).
