// Compare untouched SVG bytes first, then independently rasterize both sides.
// Optional first argument selects a different directory with the same structure.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const root = process.argv[2] || fileURLToPath(new URL('../results/', import.meta.url));
const cases = JSON.parse(readFileSync(join(root, 'cases.json'), 'utf8'));
if (!cases.length || new Set(cases.map(c => c.index)).size !== cases.length)
  throw Error('Expected a nonempty cases.json with unique indexes');

const width = 400, height = 520;
// Optional fast path for repeated runs on Linux. Explicitly load only the
// installed Liberation family instead of scanning all system fonts per render.
const fontDir = process.env.TBD_FONT_DIR;
if (fontDir) {
  for (const name of ['LiberationSerif-Bold.ttf', 'LiberationSerif-Italic.ttf', 'LiberationMono-Bold.ttf']) {
    if (!existsSync(join(fontDir, name))) throw Error('Missing ' + name + ' in ' + fontDir);
  }
}
const font = {
  loadSystemFonts: !fontDir,
  ...(fontDir ? { fontDirs: [fontDir] } : {}),
  defaultFontFamily: 'Liberation Serif',
  serifFamily: 'Liberation Serif',
  monospaceFamily: 'Liberation Mono'
};
function render(source) {
  // Change only names in a font-family attribute. A project title can contain
  // "Times" and must remain untouched. Both inputs get the same substitution.
  const svg = source.toString('utf8').replace(/font-family="[^"]*"/g, attr =>
    attr.replace(/\bTimes(?: New Roman)?\b/g, font.serifFamily));
  const image = new Resvg(svg, { font, fitTo: { mode: 'width', value: width } }).render();
  if (image.width !== width || image.height !== height)
    throw Error(`Expected ${width}x${height}, got ${image.width}x${image.height}`);
  return image.pixels;
}

// Compare RGBA bytes with no tolerance. Count a changed pixel only once,
// even when several channels change. Coordinates in the bounding box are inclusive.
function comparePixels(a, b) {
  if (a.equals(b)) return { changedPixels: 0 };
  let changedPixels = 0, left = width, top = height, right = -1, bottom = -1;
  for (let i = 0; i < width * height; ++i) {
    if (a.readUInt32LE(4 * i) === b.readUInt32LE(4 * i)) continue;
    changedPixels++;
    const x = i % width, y = Math.floor(i / width);
    left = Math.min(x, left);
    top = Math.min(y, top);
    right = Math.max(x, right);
    bottom = y;
  }
  return { changedPixels, bounds: { left, top, right, bottom } };
}

// A differing byte count measures unequal positions, plus any trailing bytes.
// It is deliberately not an edit distance.
function compareBytes(a, b) {
  if (a.equals(b)) return { changedBytes: 0 };
  const n = Math.min(a.length, b.length);
  let first = n, changedBytes = Math.abs(a.length - b.length);
  for (let i = 0; i < n; ++i) {
    if (a[i] === b[i]) continue;
    first = Math.min(first, i);
    changedBytes++;
  }
  const excerpt = buf => buf.subarray(Math.max(0, first - 20), first + 38).toString('utf8');
  return { changedBytes, firstByteOffset: first, referenceExcerpt: excerpt(a), evmExcerpt: excerpt(b) };
}

const rows = cases.map(({ index, projectIndex, id, title, artist, motif, seed }) => {
  if (!Number.isSafeInteger(index) || index < 0) throw Error('Invalid case index');
  const row = { index, projectIndex, id, title, artist, motif, seed };
  try {
    const reference = readFileSync(join(root, 'reference', index + '.svg'));
    const evm = readFileSync(join(root, 'svg', index + '.svg'));
    Object.assign(row, { referenceBytes: reference.length, evmBytes: evm.length }, compareBytes(reference, evm));
    Object.assign(row, comparePixels(render(reference), render(evm)));
  } catch (err) {
    row.error = err.message;
  }
  return row;
});
const byteMatches = rows.filter(r => r.changedBytes === 0).length;
const pixelMatches = rows.filter(r => r.changedPixels === 0).length;
const rendered = rows.filter(r => !r.error);
const differences = rows.filter(r => r.error || r.changedBytes || r.changedPixels);
const changedPixels = rendered.reduce((s, r) => s + r.changedPixels, 0);
const totalPixels = rendered.length * width * height;
const summary = {
  cases: rows.length, byteMatches, pixelMatches, renderErrors: rows.length - rendered.length,
  changedPixels, totalPixels, width, height, font, renderer: '@resvg/resvg-js', tolerance: 0
};
writeFileSync(join(root, 'comparison.json'), JSON.stringify({ summary, differences, rows }, null, 2) + '\n');
console.log(`SVG parity: ${byteMatches}/${rows.length} byte exact, ${pixelMatches}/${rows.length} pixel exact. ${changedPixels}/${totalPixels} pixels differ at ${width}x${height}. ${summary.renderErrors} errors.`);
if (differences.length) {
  console.error('First mismatches (see comparison.json for all):', differences.slice(0, 3));
  process.exitCode = 1;
}
