# Integrate the TBD renderer into ripe0x/pin PR #449

Work on the current head of the existing draft PR, premint-v1. Deliver tested code and a Sepolia rehearsal runbook. Commit and push to that PR branch without merging or marking ready. No public broadcasts, wallet setup, secrets, or real funds. Local Anvil only. No frontend work.

## Review first

Read the repository guidance, issue #448, PR discussion and latest commits, docs/pnd-tbd.md, docs/pnd-tbd-audit-brief.md, and the existing contracts, tests and scripts under contracts/. Use the current PR code as authoritative. The package is a separate local benchmark based on 9f07698. Never copy bench/pin over current contracts. In particular exitGrace is now configurable for new projects and fixed at creation. The older PR description may be stale.

Before editing integration code, independently review all four src contracts, their dependencies and scripts. Treat the candidate as unreviewed. Document findings by severity, affected code, impact, evidence and proposed fix in a review note before integration. Include unresolved questions even if the sample suite passes. Then proceed autonomously, fix verified issues and add regression tests. Escalate material changes to financial or product behavior rather than silently changing it.

Review packed frame records, assembly bounds, recursion, arithmetic and rounding, determinism, all supported inputs, XML and JSON escaping, UTF8 validity, long words, whitespace, combining marks, missing fonts, rendering failures and response sizes. Check clone initialization, immutable module wiring, access control, artist transfers, renderer replacement, collection and token metadata, publication and locking. Ensure failures cannot interfere with funding, transfers or exits. Assess alternatives and simplify where justified.

Read README.md. From the extracted package run npm ci --ignore-scripts and npm test after inspecting the code. Node 24 and Anvil 1.7.1 were used. Set ANVIL to your local binary if needed. The compact package includes the reference generator and recorded measurements. Tests regenerate the SVGs, comparison report and viewer. Preserve the original results separately before rerunning. Solc 0.8.24, optimizer 200, via IR and Cancun were used, including MCOPY. Resolve differences with Foundry and CI without casually changing unrelated contracts' build settings.

## Product and integration

TBD funds one future artwork. The transferable NFT shows a generative silver card until publication. Make this the default for new projects. Reuse the token name as title, store a stable artist credit independent of the wallet, and derive a deterministic seed from the project token address. Document the mapping to the existing seed format. Use the ID for variation. No seed controls or rerolls. Prefer creation or activation over an extra configuration transaction. Anyone can create a project for an artist, so ensure the artist can confirm the credit before activation. Avoid an active but unconfigured default card.

Preserve all nine silver compositions, nested cells, sharp bevels, navy text, adaptive title sizing and breaks, italic credit and plain token number. No colored cells, back, links, progress, financial data or extra branding. Generate the complete SVG and JSON during the pending tokenURI read, with no remote assets, per mint artwork writes or rendering at mint. Keep collection metadata separate and preserve custom renderers. Do not use setArtwork to install the placeholder.

Preserve early and public attributes, transferability, recipient mints, address caps, metadata refresh events, revisions, animation only art, clearing back to pending, and the existing distinction between publishing, complete(), lockArtwork() and freezeRenderer(). Do not change funding, stream, exit, grace, remint, fee or royalty behavior.

## Verification

Keep a compact repeatable parity test. Compare the actual integrated Solidity generator to all 162 original JavaScript SVGs with their original seeds, plus real factory clones using address derived seeds and matching JavaScript inputs. Do not add a production seed override. Decode the actual tokenURI. Check byte parity and document differences. Test output stability through transfers, artist changes, remints, publishing, clearing, revisions and locks. Test malformed inputs, extreme IDs, authorization, clone isolation, unminted and burned tokens, and renderer failures. Fuzz bounds and layout invariants.

Benchmark current stock and integrated builds under comparable settings. Report code sizes, deployment, project setup, activation, first and subsequent mints, transfer, publication and reads. Prior local results were 162 exact matches, zero extra mint gas, roughly 10.36M shared deployment gas and 1.48M median pending read. 143/162 reads passed a simulated 2M cap, all passed 3M. Extreme Unicode reached 4.08M. These are comparisons, not required thresholds. No further gas optimization requested unless a concrete compatibility or correctness problem warrants it.

Run the current PR's Foundry unit, fuzz, invariant, reference and relevant regression checks and script/test/e2e-tbd-anvil.sh. Exercise deployment scripts on a fresh local chain. Distinguish preexisting failures and state precisely what was skipped.

## Prepare Sepolia

Update deployment scripts, module and clone readback checks, source verification commands, ABI exports, documentation and reviewer brief. Prepare a runbook with exact commands, safe environment examples, chain ID 11155111 guard, role addresses, test ETH requirements, expected events, balances, timing, pass criteria and recovery steps. Separate factory owner, creator, artist, payout, fee recipient and collector wallets. Keep artist activation separate from creator authority.

Rehearse locally and prepare three Sepolia scenarios. Cover successful funding with multiple collectors, advance and stream claims, transfer, publication, revision, completion and optional locks. Cover partial streaming, holder exit, reopened spots, remint, grace and expiry. Cover a missed minimum with refunds and no artist or platform revenue. Include public sales, recipient mints, fees, royalties and limits. Separate local time jumps from real elapsed time. Include checks in currently supported testnet viewers, metadata refresh and a direct RPC decoder for the SVG and JSON.

Review the final diff independently. Update the existing PR description with results, known limitations, and remaining checks. Report findings and resolutions, changes, parity, gas, tests, blockers, commit SHA, readiness judgment and exactly what the owner needs to supply for rehearsal. Stop before any public transaction. Do not claim a mainnet audit.
