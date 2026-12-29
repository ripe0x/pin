# TBD silver renderer

The Solidity implementation generated the exact SVG bytes from the playground for all 162 cases. Open [the comparison](results/solidity.html) locally to inspect the two saved outputs for each case, the gas measurements, or the gas price calculator. No wallet or server is required for the saved comparison.

## What was measured

The benchmark uses the token and factory from [PND PR 449 at 9f07698](https://github.com/ripe0x/pin/tree/9f076981fb15677ff6449c5c49229dcba556c7cc/contracts/src/tbd) on an isolated Anvil chain. It deploys two factories and compares their project clones with the same artist, terms, buyer, and actions. One uses the stock renderer and one uses the silver renderer. For each of the 18 gallery projects it mints through the last sampled ID using the real mint function, including ID 100007. No storage overrides, substitute owners, or remote calls are needed.

The gallery samples nine successive IDs per project. Each of the nine frame compositions appears 18 times. The expected SVGs come from the JavaScript renderer in playground revision addca505e96bb582f012877a7ef22cb7a1df16c8. The HTML tables are a different representation. The comparison concerns the SVGs.

| Operation | Measured gas |
| --- | ---: |
| Deploy three shared modules and silver renderer implementation | 10,358,031 |
| Deploy stock renderer implementation | 1,560,301 |
| Additional deployment cost over stock | 8,797,730 |
| Configure one card, median of 18 | 120,282 |
| First early mint, both versions | 183,281 |
| Next early mint by the same buyer, both versions | 97,781 |
| Transfer, both versions | 62,396 |
| Publish the sample URI, stock / silver | 91,754 / 91,819 |

The first three deployment figures are alternative totals or differences. Do not sum them. Both versions also need the same token implementation and factory. Artist setup is a separate transaction and stores a display name and a 32 bit seed. It ranged from 107,888 to 221,067 gas. It excludes factory creation, optional collection metadata, and activation. The paired control in [config.json](results/config.json) includes those figures. Both tests use the same placeholder collection URI and description. The artist can set or omit those.

| Read | Minimum | Median | 95th percentile | Maximum |
| --- | ---: | ---: | ---: | ---: |
| Generate SVG directly | 484,783 | 854,337 | 1,269,073 | 1,464,137 |
| Pending tokenURI | 912,334 | 1,480,088 | 2,164,093 | 2,440,077 |
| Published tokenURI | 81,202 | 86,477 | 117,793 | 117,793 |

The pending read includes the nested calls, metadata, and Base64 encoding. The direct render and full read are separate measurements. Published reads use a short test URI. The benchmark checks 162 pending and 18 published cases, with medians rounded to the closest gas unit and the nearest rank for the 95th percentile.

Read measurements use Anvil's debug_traceCall with callTracer and include the intrinsic transaction cost. The script checks the traces against mined transaction receipts for the first token of each project. The CSV records the intrinsic amounts separately. Ordinary eth_call requests do not charge the collector a network fee. Another contract calling the renderer inside a transaction would consume gas. For illustrative ETH costs, multiply paid gas units by the gas price in gwei and divide by 1 billion. Network specific data fees and provider charges are outside the measurement.

## Compatibility

All 162 pending calls worked with a 3,000,000 gas allowance. At 2,000,000 only 143 succeeded. The limits are local test inputs. They are not claims about a particular provider. A separate 180 character Chinese title and 72 emoji byline used 4,077,585 gas for tokenURI(1), failing at 3 million and passing at 5 million. These examples do not establish a worst case bound. A very long metadata description can increase the cost further. Test target RPC and marketplace readers against dense frames and long inputs before release.

The contract emits literal SVG text, font sizes, and line positions. Font files are not embedded. A byte match and a pixel match in the same renderer do not ensure identical font substitution across clients. The desktop raster test uses resvg at 400 × 520 with both sides mapped to the same Liberation fonts. The raw byte test does not modify either SVG. One run compares 33,696,000 pixels. Unicode support covers UTF8 validation, Latin 1 metrics, common accents, and conservatively sized fallback characters. Complex scripts, grapheme clusters, arbitrary word lengths, and full Unicode normalization warrant more testing. The sample suite is evidence for these inputs only.

## Structure

* [SilverFrames.sol](src/SilverFrames.sol) reproduces the playground's visual sequence, cell partitions, rotations, corner ownership, and nested insets. The seed is visual input and provides no fairness guarantee.
* [SilverType.sol](src/SilverType.sol) validates text and computes glyph width estimates, balanced line breaks, artist credit, and number placement using integer arithmetic. Project titles and credits must be nonblank, valid UTF8 with at most 180 and 72 Unicode scalars respectively.
* [SilverArt.sol](src/SilverArt.sol) turns the packed partitions and text into a standalone SVG. The helper addresses are immutable. It can regenerate a card from its original inputs independently of a token's current metadata.
* [TBDRendererSilver.sol](src/TBDRendererSilver.sol) adapts the stock renderer. The artist calls configureCard once before publication, preferably before activation. Unconfigured projects use the stock placeholder. A configured project uses the token name, original independent credit, seed and token ID. It needs no media writes at mint and no ownership restrictions. The collection image remains separate. setArtwork switches the token to artist media. Revisions, clearing, animation only publication, and artwork locking follow the stock implementation. The artist supplied final media is only onchain if the artist supplies it that way.
* [bench/pin](bench/pin) contains the stock PR snapshot. The benchmark compiles it with pinned npm dependencies and the same build settings as the new code. This is a reproducible local comparison. The PR's default Foundry profile does not set viaIR or Cancun. This port uses both, including MCOPY, so carry those settings into an integration build and recheck the complete suite. No GitHub change or public deployment is included.

## Reproduce

Use Node 24 and npm. Linux x64 uses the pinned Anvil package. For other architectures set ANVIL to the path to a compatible Anvil executable. Install Liberation Serif and Liberation Mono for the pixel test. The byte test is font independent.

```sh
npm ci --ignore-scripts
npm test
```

The scripts compile with solc 0.8.24, via IR, 200 optimizer runs and Cancun, then start and stop a local Anvil 1.7.1 instance. No credentials are used. The run mints over 100,000 local tokens and can take several minutes. For the recorded raster environment, set TBD_FONT_DIR to the directory with the Liberation font files. To inspect existing outputs without compiling, open results/solidity.html. To rerun the pixel comparison only, use npm run compare after installing dependencies. To regenerate the three card preview use node scripts/preview.mjs.

[Measurements](results/cases.csv) include exact SVG hashes, payload sizes, nested frame and type calls, and capped read results. The numeric index maps directly to the corresponding file under results/svg and results/reference. The data is also available as JSON, with project costs in projects.json and separate edge cases in stress.json. The implementation is benchmarked locally and has not been audited or deployed to a public network.
