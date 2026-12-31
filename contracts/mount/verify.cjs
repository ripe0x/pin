// Usage: node verify.cjs <folder-of-raw-svg-files> [> results.json]
// npm install @resvg/resvg-js sharp playwright && npx playwright install chromium
// CHROMIUM_PATH can point to an existing Chromium binary.
// Only Chromium sees the data URI. Both server engines receive the decoded bytes.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const { Resvg } = require("@resvg/resvg-js");
const { chromium } = require("playwright");

const W = 1200,
  H = 1560;
async function raster(buffer) {
  const { data, info } = await sharp(buffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height, info.channels], [W, H, 4]);
  return data;
}

// Black ink on opaque light paper. Compare binarized ink masks, counting
// directional misses farther than a one-pixel antialiasing allowance.
function compare(a, b) {
  assert.equal(a.length, W * H * 4);
  assert.equal(b.length, a.length);
  let union = 0,
    intersection = 0,
    lost = 0,
    added = 0,
    ref = 0,
    seen = 0;
  let refCoverage = 0,
    testCoverage = 0;
  const near = (pixels, i) => {
    for (const dy of [-4 * W, 0, 4 * W])
      for (const dx of [-4, 0, 4]) {
        if (pixels[i + dx + dy] < 130) return true;
      }
    return false;
  };
  for (let i = 0; i < a.length; i += 4) {
    if (a[i + 3] !== 255 || b[i + 3] !== 255) throw Error("Transparent pixel");
    // Integrate red-channel coverage between ink #171715 and paper #f6f4eb.
    refCoverage += 246 - a[i];
    testCoverage += 246 - b[i];
    const x = a[i] < 130,
      y = b[i] < 130;
    if (x || y) union++;
    if (x && y) intersection++;
    if (x) ref++;
    if (y) seen++;
    if (x && !y && !near(b, i)) lost++;
    if (y && !x && !near(a, i)) added++;
  }
  assert(ref > 0 && seen > 0, "Blank image");
  return {
    iou: intersection / union,
    binaryChange: (seen - ref) / ref,
    inkChange: (testCoverage - refCoverage) / refCoverage,
    lost,
    added,
  };
}

async function main() {
  const folder = process.argv[2];
  assert(folder, "Supply a path containing SVGs");
  const files = fs
    .readdirSync(folder)
    .filter((f) => /\.svg$/i.test(f))
    .sort();
  assert(files.length > 0, "No SVG files");
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
  });
  try {
    const page = await browser.newPage();
    await page.route("**/*", (r) => r.abort());
    const checks = [];
    for (const file of files) {
      const source = fs.readFileSync(path.join(folder, file));
      const uri = "data:image/svg+xml;base64," + source.toString("base64");
      const svg = Buffer.from(uri.split(",")[1], "base64");
      const body = svg.toString("utf8");
      const ids = [...body.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
      const refs = [...body.matchAll(/\bhref="([^"]+)"/g)].map((m) => m[1]);
      const targets = new Set(ids);
      assert.equal(ids.length, targets.size, file + ": repeated ID");
      assert(
        refs.length &&
          refs.every((r) => r.startsWith("#") && targets.has(r.slice(1))),
        file + ": unexpected href",
      );
      assert(
        !/<(?:text|script|style|image)\b/i.test(body),
        file + ": unexpected element",
      );
      const png = await page.evaluate(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.getContext("2d").drawImage(img, 0, 0);
        return canvas.toDataURL("image/png").split(",")[1];
      }, uri);
      const reference = new Resvg(svg, {
        font: { loadSystemFonts: false },
      }).render().pixels;
      const chrome = await raster(Buffer.from(png, "base64"));
      const lib = await raster(svg);
      checks.push({
        file,
        references: refs.length,
        chromium: compare(reference, chrome),
        librsvg: compare(reference, lib),
      });
    }
    const summary = {};
    for (const engine of ["chromium", "librsvg"]) {
      const row = checks.map((r) => r[engine]);
      const minIoU = Math.min(...row.map((r) => r.iou));
      const maxAbsInkChange = Math.max(
        ...row.map((r) => Math.abs(r.inkChange)),
      );
      const missed = row.reduce((s, r) => s + r.lost + r.added, 0);
      summary[engine] = { minIoU, maxAbsInkChange, missed };
      if (minIoU < 0.97 || maxAbsInkChange > 0.015 || missed > 0)
        process.exitCode = 1;
    }
    const versions = {
      chromium: browser.version(),
      librsvg: sharp.versions.rsvg,
      resvg: require("@resvg/resvg-js/package.json").version,
    };
    console.log(
      JSON.stringify(
        { versions, count: checks.length, summary, checks },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
