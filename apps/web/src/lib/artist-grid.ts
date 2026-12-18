export const cardWidth = 1200
export const cardHeight = 630
export const maxWorks = 4
const gap = 6
const minSide = 144
const minArtWidth = 432
export const maxArtWidth = 756

type Size = { width: number; height: number }
type Tile = Size & { left: number; top: number; fit: "cover" | "contain" }

// Each pattern partitions the original sequence into rows. Try its transpose
// as columns too. Read a two-by-two grid across, even when fitting by column.
const patterns = [
  [],
  [[1]],
  [[2]],
  [[1, 2], [2, 1], [3]],
  [[2, 2], [1, 3], [3, 1], [1, 2, 1], [2, 1, 1], [1, 1, 2], [4]],
]

// Divide an integer span, reserving space for narrow works before rounding.
// The last tile absorbs rounding so the frame always ends at the edge.
function divide(span: number, weights: number[]) {
  let remaining = span - gap * (weights.length - 1)
  if (remaining < minSide * weights.length) return null
  let total = weights.reduce((a, b) => a + b, 0)
  const sizes: number[] = []
  for (const i of weights.map((_, i) => i).sort((a, b) => weights[a] - weights[b])) {
    const size = Math.max(minSide, Math.round(remaining * weights[i] / total))
    sizes[i] = size
    remaining -= size
    total -= weights[i]
  }
  return sizes
}

function layout(ratios: number[], pattern: number[], columns: boolean) {
  let next = 0
  const twoByTwo = pattern.length === 2 && pattern.every(count => count === 2)
  const groups = columns && twoByTwo
    ? [[0, 2], [1, 3]]
    : pattern.map(count => Array.from({ length: count }, () => next++))
  const weights = groups.map(group => group.map(i => columns ? 1 / ratios[i] : ratios[i]))
  const sums = weights.map(row => row.reduce((a, b) => a + b))
  const gutters = groups.map(group => gap * (group.length - 1))
  const seams = gap * (groups.length - 1)

  // A row's height is (panel width - gutters) / sum of aspect ratios.
  // Solve for the shared width that fills 630px. Columns already have a
  // shared height, so simply add their natural widths.
  const natural = columns
    ? seams + sums.reduce((sum, r, i) => sum + (cardHeight - gutters[i]) / r, 0)
    : (cardHeight - seams + sums.reduce((sum, r, i) => sum + gutters[i] / r, 0)) /
      sums.reduce((sum, r) => sum + 1 / r, 0)
  const width = Math.max(minArtWidth, Math.min(maxArtWidth, Math.round(natural)))
  const span = columns ? cardHeight : width
  const lengths = divide(columns ? width : cardHeight, sums.map((r, i) => (span - gutters[i]) / r))
  if (!lengths) return

  const tiles: Tile[] = []
  let offset = 0
  let loss = 0
  for (const [i, group] of groups.entries()) {
    const sizes = divide(span, weights[i])
    if (!sizes) return
    let start = 0
    for (const [j, index] of group.entries()) {
      const rect = columns
        ? { left: offset, top: start, width: lengths[i], height: sizes[j] }
        : { left: start, top: offset, width: sizes[j], height: lengths[i] }
      const ratio = rect.width / rect.height
      const visible = Math.min(ratio / ratios[index], ratios[index] / ratio)
      const area = rect.width * rect.height / (width * cardHeight)
      loss += (1 - visible) ** 2 + (area - 1 / ratios.length) ** 2
      tiles[index] = { ...rect, fit: visible < 2 / 3 ? "contain" : "cover" }
      start += sizes[j] + gap
    }
    offset += lengths[i] + gap
  }
  // Crop and relative prominence matter more than a square artwork panel.
  const score = loss / ratios.length + 0.25 * ((width - cardHeight) / cardHeight) ** 2
  return { grid: { width, tiles }, score }
}

export function artistGrid(works: Size[]) {
  const ratios = works.slice(0, maxWorks).map(work => work.width / work.height)
  let best: ReturnType<typeof layout>
  for (const pattern of patterns[ratios.length]) {
    for (const columns of [false, true]) {
      const candidate = layout(ratios, pattern, columns)
      if (candidate && (!best || candidate.score < best.score)) best = candidate
    }
  }
  return best?.grid ?? { width: 0, tiles: [] }
}
