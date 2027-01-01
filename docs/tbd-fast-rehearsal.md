# TBD product rehearsal on Sepolia

Use a fresh checkout of `tbd-sepolia-rehearsal`. This is the wallet application. Leave the simulated preview and the two existing factories alone. This run never needs a mainnet transaction. All transaction data, campaign text, media URLs, and notes become public. Use test material.

## Prepare once

Use Node 22.18 or newer, pnpm, Foundry, Solidity 0.8.24, Python 3, jq, and PostgreSQL. Run `pnpm install --frozen-lockfile` in the root. For a checkout without contract dependencies, run from the root:

```sh
(
  cd contracts
  forge install OpenZeppelin/openzeppelin-contracts@v5.1.0 --no-git
  forge install OpenZeppelin/openzeppelin-contracts-upgradeable@v5.1.0 --no-git
  forge install foundry-rs/forge-std@v1.16.1 --no-git
  forge install Vectorized/solady@v0.1.26 --no-git
  forge install chiru-labs/ERC721A-Upgradeable@v4.3.0 --no-git
)
```

## Deploy

From the repository root with the existing `ripe0x` Foundry account:

```sh
bash contracts/script/tbd-fast.sh deploy
```

This loads the pinned deployer and Sepolia RPC from `contracts/script/env/sepolia.env`. It uses the owner and fee settings in `contracts/script/env/tbd.env`, with a five minute grace for the new factory. The script checks the chain, simulates the deploy, and measures gas against the node before prompting. Enter the keystore password once in the terminal. Forge signs 15 separate creation transactions and waits for each receipt before sending the next. The existing Sepolia token implementation is reused. Opening creation is a separate owner transaction.

Use `bash contracts/script/tbd-fast.sh plan` for a read only simulation. The local run used about 67.2 million gas across the batch. Check your Sepolia balance and the node estimate. Allow for confirmations before timing the product rehearsal. The usual `DEPLOYER_ACCOUNT` override must correspond to the configured signer. The optional `DEPLOYER_PASSWORD_FILE` replaces the interactive prompt. Keep that file private and outside the repository. Use `RPC_URL` or `TBD_SEPOLIA_RPC_URL` for a different Sepolia endpoint.

Deployment leaves creation paused. The wrapper checks onchain receipts, deployed bytecode, sender, fee, grace, and a generated SVG. It saves public settings in the ignored root file `.env.tbd-rehearsal`. Keep the file, checkout, artifacts, and Foundry broadcast and cache folders. If broadcasting stops, inspect the receipts and nonce before using `resume`. If all 15 landed but configuration failed, use `record`. Do not deploy again to recover a confirmed batch. Explorer source verification is separate.

## Start the app

Use a dedicated empty Postgres database per factory. The runner initializes the tables. With a local Postgres accepting the current user:

```sh
createdb tbd_rehearsal
export TBD_DATABASE_URL=postgres://localhost/tbd_rehearsal
export TBD_SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
bash contracts/script/tbd-fast.sh status
bash scripts/tbd-rehearsal.sh
```

Use an RPC with historical state and logs if the default endpoint cannot serve the deployment block.

Visit [Create](http://127.0.0.1:3000/tbd/create) in two browser profiles with separate Sepolia wallets. Use a third wallet for a transfer. The artist can also manage from Studio. From another terminal with the same exported settings, enable creation with `bash contracts/script/tbd-fast.sh open`. Anyone can create while open. Run `bash contracts/script/tbd-fast.sh pause` after creating the campaigns. Existing campaigns keep working. For later sessions use the same database and configuration, start the runner, and open creation only if needed.

## One session

Start the three campaigns in parallel. Set a different title on each. Keep the default price of 0.001 test ETH, minimum of two copies, 8 minute sale, 40% advance and 30 minute payout. The 5 minute completion window only shortens a longer remaining period. Time starts at activation for sales and at finalization for payouts.

1. **Successful edition.** Set early limit 3, reserve 2 and wallet limit 2. Confirm creation. Reload before saving the layout, resume, and activate. Collect two copies from A and one from B. Finalize immediately after sellout. Claim the advance, post an update, and check Activity and Collectors. Transfer one from A to C through the wallet. Return it from C and collect the reopened spot before opening public sales. Check the reduced refund. Publish a hosted image, revise it, and open public sales at 0.002 ETH. Collect a public copy from B. Mark complete. Verify the exact new deadline and that the public copy has no refund. After the deadline, claim the rest. Optional fee settlement uses `claimFee()` on that project and always pays the configured recipient.
2. **Failed edition.** Collect one copy only. After eight minutes finalize and return the token. Verify 0.001 ETH refunded before gas, zero artist proceeds, and zero fee.
3. **Unfinished edition.** Set early limit 2, sell both and finalize promptly. Leave it unpublished. Check the declining amount, then the expired return window after 30 minutes. Confirm the holder still owns the token.

Record project addresses, transaction hashes, actual gas, and any differences between wallet balances, token metadata, the feed, and Studio. The target is 40 to 55 minutes after setup. Wallet delays and network congestion can extend it.

## Operations and limits

The worker polls mined Sepolia blocks every six seconds for this build only, two blocks behind the head so a one block reorg never reaches the cursor. It checks the cursor hash and stops advancing after a reorg. For a changed cursor hash, stop the runner and point it at a fresh empty rehearsal database to replay from the verified start block. Keep the old database for comparison. Wallet actions always reread contract state. The normal worker still follows finalized blocks.

The browser defaults to public Sepolia RPC. Only set `NEXT_PUBLIC_SEPOLIA_RPC_URL` to a browser safe endpoint. The app supports hosted media links without credentials. Set server side `TBD_PINATA_JWT` for managed uploads. Email is off by default. See [optional email settings](pnd-tbd.md#rehearsing-the-campaign-flow). Keep secrets in their respective services when hosting. The standalone runner binds Next to localhost. Never expose the local test chain.

For a repeatable test without spending Sepolia ETH run `bash contracts/script/test/tbd-product-anvil.sh` with initdb and postgres on PATH. This launches a disposable database and an isolated Anvil chain on ports 15432 and 18545. It exercises transaction builders, real Solidity and indexing. Browser wallet signing and external providers still require the Sepolia run.
