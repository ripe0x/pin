# Empty Mount for TBD

A shared renderer draws the placeholder before an artist publishes. Each edition has one layout. The only visible change between copies is the number. The collection cover omits the number.

For the [Sepolia product rehearsal](../../docs/tbd-fast-rehearsal.md), the app calls `setEdition(description, credit, seed)` before activation to set the description and mount together. Later description edits call `setProject(description, "")` and preserve the seed.

## Integration

1. Build from `contracts` with the dependencies in the [contract guide](../README.md). Run `forge build src/tbd src/mount script/DeployTBDMount.s.sol` before `forge script script/DeployTBDMount.s.sol`. The latter simulates the deployment. Only the layout code uses IR. Solidity 0.8.24, Cancun and 200 optimizer runs are pinned.
2. The script creates ten data pages, Plain, Repeat, Outline and the renderer implementation in separate transactions. For a local broadcast use an isolated Anvil node, an unlocked local sender and `--slow`. The constructor checks the ordered page code hashes against the bank constant. Verify the implementation's `mount()`, the engine's `plain()`, `repeat()`, and the generated images before opting in.
3. The script leaves the factory alone. Its owner can use `setRendererImplementation` for future projects. Existing clones keep their renderer. No token, settlement, exit or mint changes are required.
4. Read `coverage(title, credit)` and `svg(title, credit, seed, 1)` on Outline to preview. Roll a new uint32 seed locally until the artist likes it. The artist calls `setMount(credit, seed)` on the renderer clone before the first mint, ideally before activation. This can be done once after previewing. If omitted, the default seed comes from the project address and the byline stays blank. The first mint closes this setter even after an exit or refund.
5. A custom pending URL set through `setProject` wins over the mount. An empty URL restores the generated card. Publishing an image or animation bypasses the generator. Clearing both restores the pending state. Publication, artwork lock, renderer freeze and project completion retain their separate meanings.

### Text and compatibility

Normalize to NFC. Title limit 100 UTF-16 units, display credit 72, measured before whitespace cleanup. The token's name is authoritative. Oversized or empty titles retain the base metadata without a generated image. They can use a custom pending image. Keep the token name valid UTF-8 at creation.

The glyph bank covers printable ASCII, Latin-1 apart from soft hyphen, curly quotes, en and em dashes, ellipsis, euro, trademark and bullet. The edition number uses its own digits. Coverage returns a boolean per field. A false field uses escaped SVG text and depends on fonts in the viewer. Preview scripts outside the bank on the target viewer. Use a custom pending image when the viewer lacks the required glyphs. Never substitute missing letters in a name.

The original font notices and OFL are in the directory page and [OFL.txt](outlines/OFL.txt). The committed pages are the deployment source. Rebuild with fontTools and `python3 outlines/bank.py` from this directory against the same Liberation font files. A change in fonts or tools can change the bytes and requires review of the bank hash and reference images.

## Reusing the glyph bank

Any contract can set type with the bank. Read it through the engine, or read the pages directly.

- `glyphPages()` returns the ten page addresses in order. Hash their code hashes in that order and compare with `BANK` to confirm the genuine bank.
- `slot(codepoint)` maps a Unicode scalar to its bank slot.
- `glyph(face, codepoint)` returns the advance, the SVG path data and the kerning records for one character. It reverts with `UnsupportedGlyph` when the face lacks it.

Faces: 0 Liberation Sans, 1 Sans Bold, 2 Serif, 3 Serif Italic, 4 Mono, which holds only the digits and `#`. Coordinates are font units, 2,048 per em, with y pointing up. Draw a glyph with `scale(s -s)` and advance the pen by its advance plus any kerning adjustment. TBD layouts add their own tracking, which is not part of the bank.

### Page format

Each page's runtime is a STOP byte followed by data, so offsets below count from byte 1 of the code. Page 0 starts with the directory: 5 faces × 256 slots × 8 bytes, indexed by `face * 256 + slot`. Each record is big endian:

| Bytes | Field |
| --- | --- |
| 0 | Page holding the glyph, 0 to 9 |
| 1 to 2 | Offset of the glyph within that page's data |
| 3 | Number of kerning records |
| 4 to 5 | Path length in bytes |
| 6 to 7 | Advance. Zero means the face does not cover the slot |

At the offset come the kerning records, 3 bytes each: the slot of the following glyph, then a signed 16-bit adjustment. The ASCII SVG path data follows immediately. Slots below 127 and from 160 to 255 are the code points themselves, except the soft hyphen. Slots 128 to 137 hold, in order, the left and right single quotes, the left and right double quotes, the en dash, the em dash, the ellipsis, the euro, the trademark sign and the bullet. The font notices and the OFL follow the directory on page 0. Anyone reusing the outlines takes them under that licence.

## Local verification

From `contracts`, run `forge test` and build the artifacts above. From `contracts/mount` with Node 22+ and Anvil on PATH, run the following commands.

```sh
npm install --prefix . --no-save --package-lock=false ethers@6.15.0 @resvg/resvg-js@2.6.2 sharp playwright
npx playwright install chromium
node bench.mjs
node verify.cjs out/gallery
```

The benchmark starts its own loopback Anvil. It creates projects through TBDFactory, sets the seed and credit, activates, mints the actual IDs, decodes both Base64 layers, and compares the SVG hashes against the original standalone path fixtures. It checks collection covers, public mint, publishing and clearing. The verifier loads Base64 images in Chromium and compares ink against resvg and librsvg. Run it with CHROMIUM_PATH to select an installed browser.

### Results

[All 48 samples](measurements.json) use the actual token and renderer clones. Gas is from a local transaction receipt for the same calldata as the read, including intrinsic gas. A normal RPC read costs the collector no ETH. Minting never renders. Shared deployment gas excludes the existing token and factory.

| Measurement | Result |
| --- | ---: |
| Shared deployment, all 14 transactions | 65,961,806 gas |
| Artist configuration, gallery | 107,559 to 362,557 gas |
| Median tokenURI, gallery | 1,775,350 gas |
| Largest tokenURI, gallery | 5,723,347 gas |
| Largest ABI response, gallery | 40,384 bytes |
| Largest ABI response, distinct character test | 110,592 bytes |
| Largest tokenURI, distinct character test | 16,205,981 gas |
| Published example with an IPFS image | 73,276 gas |

All 24 reference SVGs matched byte for byte. Every ink pixel was within one pixel of the comparison render in Chromium 133, librsvg 2.63.4 and resvg 2.6.2 at 1200 × 1560. Four additional examples exercise the native text path. Their font coverage is viewer dependent.

All 48 returned complete results at 20M call gas. The four artificial high diversity inputs exceeded our tighter 10M check. Each new contour costs bytes. Repetition reuses a definition. Test the final metadata including the description on the intended RPC and indexer before opening a sale. The limits here are test budgets, not marketplace guarantees. The hex result takes twice the ABI payload plus two characters, before the JSON envelope. Live marketplace indexing and refresh after publication still need a supported deployment.
