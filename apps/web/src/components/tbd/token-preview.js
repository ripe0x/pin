// Empty Mount. The project seed selects one layout for every edition.
// All runs and glyph caches are local to a single render.
import glyphs from "./token-glyphs.js"

const paper = "#f6f4eb",
  ink = "#171715"
const round = Math.round
function sequence(seed) {
  let s = seed
  return (n) => {
    s = (s + 0x9e3779b9) >>> 0
    let a = Math.imul(s ^ (s >>> 16), 0x7feb352d)
    a = Math.imul(a ^ (a >>> 15), 0x846ca68b)
    return ((a ^ (a >>> 16)) >>> 0) % n
  }
}
function clean(str, max, fallback) {
  if (typeof str !== "string") throw new TypeError("Expected a title and an artist name")
  const result = str
    .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "\ufffd")
    .replace(/\s+/gu, " ")
    .trim()
    .normalize("NFC")
  if (!result) return fallback
  if (result.length <= max) return result
  // An existing account name may be longer than the allowed display credit.
  return (
    result
      .slice(0, max - 1)
      .replace(/[\ud800-\udbff]$/, "")
      .trimEnd() + "…"
  )
}
function escaped(s) {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
}
function numberOf(value) {
  if (typeof value === "number" && !Number.isSafeInteger(value))
    throw new RangeError("Pass large token IDs as strings")
  const s = String(value)
  if (!/^(0|[1-9][0-9]{0,77})$/.test(s) || BigInt(s) >= 1n << 256n)
    throw new RangeError("Expected a uint256 edition number")
  return s === "0" ? "" : "#" + s
}

// The layout contracts round nominal glyph advances to 1/10000 em.
const widths = [0, 1, 2, 3].map((face) =>
  Array.from({ length: 95 }, (_, i) => round((glyphs[face * 256 + 32 + i][0] * 10000) / 2048) / 10000),
)

// Interleave the principal directions so neighboring choices look different.
function opening(seed, floor) {
  const rnd = sequence(seed),
    range = (a, b) => a + rnd(b - a + 1)
  const s = seed % 7
  const side = s === 2 || s === 5
  const reverse = s === 0 || s === 2 || s === 4
  const face = 1 + (((seed % 3) + (Math.floor(seed / 7) % 3)) % 3)
  const available = floor - 24
  const full = side ? available : 352
  const depth = side ? 352 : available
  const cross = rnd(100) < 51 ? full : range(Math.ceil(full * 0.39), Math.floor(full * 0.91))
  const span = range(Math.round(depth * 0.29), Math.round(depth * (side ? 0.73 : 0.79)))
  const shortfall = full - cross
  const slide = [0, shortfall, round(shortfall * 0.5), rnd(shortfall + 1)][rnd(4)]
  const offset = rnd(5) < 4 ? 0 : range(6, Math.round(depth * 0.085))
  const left = side ? (reverse ? 376 - offset - span : 24 + offset) : 24 + slide
  const y = side ? 24 + slide : reverse ? 24 + offset : floor - offset - span
  return { face, box: [left, y, side ? span : cross, side ? cross : span] }
}

const tracking = [-0.031, -0.052, -0.043, -0.043]
const sans = "Arial,Liberation Sans,Helvetica,sans-serif",
  serif = "Times New Roman,Liberation Serif,Times,serif"
// Solidity stores five decimal places per layout unit.
const fmt = (n) => round(n * 1e5) / 1e5
const down = (n) => Math.floor(n * 1e5 + 1e-7) / 1e5
const segmenter =
  typeof Intl.Segmenter === "function" ? new Intl.Segmenter("en", { granularity: "grapheme" }) : null
const symbols = new Map([
  ["°", [0.4, 0.4, 0.4, 0.4]],
  ["’", [0.223, 0.278, 0.333, 0.333]],
  ["‘", [0.223, 0.278, 0.333, 0.333]],
  ["“", [0.34, 0.5, 0.45, 0.56]],
  ["”", [0.34, 0.5, 0.45, 0.56]],
  ["–", [0.56, 0.56, 0.5, 0.5]],
  ["ß", [0.611, 0.611, 0.5, 0.5]],
  ["ø", [0.62, 0.62, 0.5, 0.5]],
  ["×", [0.584, 0.584, 0.564, 0.675]],
])
function advance(c, f) {
  if (symbols.has(c)) return symbols.get(c)[f]
  if ("ďľťƠơƯư".includes(c)) return 0.86
  const i = c.normalize("NFD").codePointAt(0) - 32
  if (c !== "i" && i === 73 && f === 0) return 0.28
  return i >= 0 && i < 95 ? widths[f][i] : 1.12
}
function measure(s, f) {
  let sum = -tracking[f]
  for (const c of s) if (!/\p{Mark}/u.test(c)) sum += advance(c, f) + tracking[f]
  return sum
}

// Construct legal break points once per face. Spaces have a width, discretionary
// breaks within an unusually long string do not. No hyphen or ellipsis is added.
function tokens(s, f, force) {
  const list = []
  for (const word of s.split(" ")) {
    const w = measure(word, f)
    if (!force && w <= 11.8 && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(word)) {
      list.push({ s: word, w, join: " ", cost: 0 })
      continue
    }
    // Keep the components of a long identifier intact when they can fit.
    // Break after punctuation or before the next capital in a compound word.
    const parts = word.split(/(?<=[_./-])|(?<=[a-z])(?=[A-Z])/u)
    let join = " "
    for (const part of parts) {
      if (!part) continue
      if (
        !force &&
        measure(part, f) <= 11.8 &&
        !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(part)
      ) {
        list.push({ s: part, w: measure(part, f), join, cost: join ? 0 : 0.04 })
        join = ""
        continue
      }
      let first = true
      const characters = segmenter ? segmenter.segment(part) : Array.from(part, (segment) => ({ segment }))
      for (const { segment: c } of characters) {
        const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(c)
        list.push({ s: c, w: measure(c, f), join, cost: join || cjk ? 0 : first ? 0.04 : 1.2 })
        first = false
        join = ""
      }
    }
  }
  return list
}
function space(t, f) {
  return t.join ? widths[f][0] + 2 * tracking[f] : tracking[f]
}
function countLines(list, f, max) {
  let len = 0,
    n = 1
  for (const t of list) {
    if (t.w > max + 1e-9) return Infinity
    if (len && len + space(t, f) + t.w > max + 1e-9) {
      n++
      len = 0
    }
    len += (len ? space(t, f) : 0) + t.w
  }
  return n
}

// Keep the chosen number of lines. Among equally large settings, reward an
// even right edge and avoid a lone word or punctuation on the final line.
function balance(list, f, max) {
  const n = list.length
  const score = Array(n + 1).fill(Infinity),
    next = Array(n)
  score[n] = 0
  for (let i = n - 1; i >= 0; i--) {
    let len = 0
    for (let j = i; j < n; j++) {
      len += (j > i ? space(list[j], f) : 0) + list[j].w
      if (len > max + 1e-7) break
      const end = j + 1
      const slack = 1 - len / max
      let loss = slack * slack + (end === n && i && slack > 0.62 ? 0.45 : 0)
      if (end < n) {
        loss += list[end].cost
        if (/^[,.;:!?)]/u.test(list[end].s)) loss += 2
        if (/^(the|a|an|of|in|to|for|on|at|from|with|and)$/i.test(list[j].s)) loss += 0.045
      }
      const total = 100 + loss + score[end]
      if (total < score[i]) {
        score[i] = total
        next[i] = end
      }
    }
  }
  const lines = []
  for (let i = 0; i < n; ) {
    let end = next[i]
    if (!end) throw new RangeError("Unbreakable glyph outside the available width")
    lines.push(
      list
        .slice(i, end)
        .map((q, j) => (j ? q.join : "") + q.s)
        .join(""),
    )
    i = end
  }
  return lines
}
function author(s) {
  if (!s) return { size: 0, lines: [], extra: 0, step: 0 }
  const w = measure(s, 0)
  if (w <= 288 / 16) return { size: fmt(Math.min(26, 288 / w)), lines: [s], extra: 0, step: 0 }
  for (const force of [false, true]) {
    const list = tokens(s, 0, force)
    for (let size = 19; size >= 12; size -= 0.5) {
      const n = countLines(list, 0, 279 / size)
      if (n > 4 || (n === 4 && size > 14) || (n === 3 && size > 16)) continue
      const lines = balance(list, 0, 279 / size),
        step = Math.ceil(size * 1.22)
      return { size, lines, extra: (lines.length - 1) * step, step }
    }
  }
  throw new RangeError("Artist credit exceeds available space")
}

function typesetter(title, f) {
  const plain = tokens(title, f, false)
  let forced
  const decomp = title.normalize("NFD")
  const high = /\p{Mark}/u.test(decomp)
  const complex = /[^\u0000-\u017F\u2000-\u206F]/u.test(title)
  const desc = /[gjpqyQ(){}\[\]|,@;_¡¦§µ¶¸¿þĳŋſ\u0316-\u0333]/u.test(decomp) || (f === 3 && title.includes("f"))
  const top = complex ? 0.98 : high ? 0.94 : 0.71
  const bottom = complex ? 0.27 : desc ? 0.245 : 0.085
  const leading = Math.max(f === 1 ? 0.92 : 0.95, top + bottom + 0.055)
  const length = measure(title, f)
  function fit(W, H, rot, relaxed = false) {
    // A rotated spine is for a short title. Never rotate a paragraph.
    if (rot && (length > 11.8 || title.length > 30)) return null
    const usable = W - (complex ? 15 : f === 3 && /[fj]/.test(title) ? 6 : 0)
    for (const force of [false, true]) {
      const list = force ? (forced ??= tokens(title, f, true)) : plain
      let lo = 16,
        hi = f === 3 && title.includes("j") ? 262 : 366,
        best = null
      while (lo <= hi) {
        const mid = (lo + hi) >> 1,
          z = mid / 2
        const n = countLines(list, f, usable / z)
        const need = (top + 0.02 + leading * (n - 1)) * z + Math.max(0, z * bottom - 10)
        if (need > H + 0.01 || (rot && n > 2)) hi = mid - 1
        else {
          best = { size: z, n, first: top * z, step: leading * z, list, limit: usable / z }
          lo = mid + 1
        }
      }
      if (best && (best.size >= 20 || force || !relaxed)) return best
      if (!relaxed) break
    }
    return null
  }
  return { fit, lines: (t) => balance(t.list, f, t.limit) }
}
function compose(setter, box, floor) {
  const [x, y, w, h] = box
  const strips = [
    ["above", 21, 24, 0, 358, y - 46],
    ["below", 21, y + h + 22, 0, 358, floor - y - h - 22],
    ["left", 24, floor + 1, -90, floor - 22, x - 46],
    ["right", 376, 23, 90, floor - 22, 354 - x - w],
  ]
  let best = null
  for (const [side, X, Y, rot, W, H] of strips) {
    if (H < 20) continue
    const out = setter.fit(W, H, rot)
    if (!out) continue
    const score = out.size * (rot ? 0.86 : 1)
    if (!best || score > best.score) best = { ...out, side, X, Y, rot, score }
  }
  return best
}
function planMount(seed, title, credit) {
  const floor = 448 - credit.extra
  const { box, face } = opening(seed, floor)
  const set = typesetter(title, face)
  const room = floor - 24
  let type = compose(set, box, floor)

  // A mount may give up space to preserve the scale of the title. Use the
  // measured text and the actual credit height rather than a character cutoff.
  const minMount = round(room * 0.3)
  const best = set.fit(358, room - minMount - 22, 0, true)
  if (!best) throw new RangeError("Title exceeds available space")
  const target = Math.min(43, Math.floor(best.size * 0.88))
  if (!type || type.size < target) {
    const high = box[1] + box[3] / 2 < floor / 2 + 12 || (box[3] === room && seed % 2 === 0)
    const q = sequence((seed ^ 0x3f4a89b) >>> 0)
    const wanted = round(room * (0.31 + q(14) / 100))
    const width = box[2] === 352 ? 352 : Math.max(150, box[2])
    const left = Math.min(box[0], 376 - width)
    let h = wanted,
      chosen
    for (; h > minMount; h -= 6) {
      chosen = set.fit(358, room - h - 22, 0, true)
      if (chosen && chosen.size >= target) break
    }
    if (h <= minMount) {
      h = minMount
      chosen = best
    }
    box.splice(0, 4, left, high ? 24 : floor - h, width, h)
    type = { ...chosen, X: 21, Y: high ? 24 + h + 22 : 24, side: high ? "below" : "above", rot: 0 }
  }

  const { X, Y, rot } = type
  const lines = set.lines(type).map((s, i) => position(s, type.size, X, Y, rot, 0, type.first + i * type.step))
  return { box, face, lines }
}

// Each line starts at its own baseline. Rotations never move the mount.
function position(text, size, x, y, angle = 0, dx = 0, dy = 0) {
  return {
    text,
    size,
    x: angle === 0 ? x + dx : angle > 0 ? x - dy : x + dy,
    y: angle === 0 ? y + dy : angle > 0 ? y + dx : y - dx,
    angle,
  }
}
function centered(rows, lines, f, size, x, y, width, angle, asc, lead) {
  lines.forEach((line, i) => {
    const dx = down(Math.max(0, width - measure(line, f) * size) / 2)
    rows.push(position(line, size, x, y, angle, dx, size * (asc + i * lead)))
  })
}
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
function extent(s, f) {
  const accents = /\p{Mark}/u.test(s.normalize("NFD"))
  const desc =
    /[pqygjQƒ]/u.test(s.normalize("NFD")) || /[pqygjQ(){}\[\]çÇ,;]/u.test(s) || (f === 3 && s.includes("f"))
  return [accents ? 0.94 : f === 1 ? 0.705 : 0.69, desc ? 0.245 : 0.03]
}
function projectHead(s, f, max) {
  const set = typesetter(s, f)
  const v = set.fit(350, max, 0, true)
  if (!v) throw new RangeError("Title too long")
  const lines = set.lines(v)
  const [asc] = extent(lines[0], f),
    [, desc] = extent(lines.at(-1), f)
  const first = v.size * asc
  const h = first + v.step * (lines.length - 1) + v.size * desc
  return {
    h,
    lines,
    size: v.size,
    draw: (x, y) => lines.map((l, j) => position(l, v.size, x, y + first + j * v.step)),
  }
}

function sidePadding(s, f) {
  return f === 3 ? (/[fj]/u.test(s) ? 0.18 : 0.1) : 0.025
}
// Short words tile the perimeter.
function patch({ title, f, seed, h }) {
  let list = tokens(title, f, false)
  const total = measure(title, f)
  const [asc, desc] = extent(title, f)
  const pad = sidePadding(title, f)
  const lead = Math.max(asc + desc + 0.05, 0.93)
  const cols = (total < 0.88 ? 6 : total < 1.85 ? 4 : 3) + (Math.floor(seed / 3) % 2)
  const gap = cols > 4 ? 7 : 11
  const width = down((352 - gap * (cols - 1)) / cols)
  let best
  for (let n = 1; n < 3; n++) {
    let s = 0
    for (let z = 95; z >= 24; z -= 0.125) {
      if (countLines(list, f, width / z - pad) <= n) {
        s = z
        break
      }
    }
    if (!s) continue
    const lines = balance(list, f, width / s - pad)
    const height = down((asc + lead * (lines.length - 1) + desc) * s)
    const count = clamp(Math.floor((h + 8) / (height + 8)), 3, 19)
    if (height * count + (count - 1) * 5 > h) continue
    let score = s * (1 - 0.018 * n)
    if (!best || score > best.score) best = { s, lines, height, count, score }
  }
  if (!best || best.s < 24) return spin({ title, f, seed, h })
  const { s, lines, height, count } = best
  const dy = fmt((h - height) / (count - 1))
  let rows = []
  for (let j = 0; j < count; j++) {
    for (let k = 0; k < cols; k++) {
      if (j && j !== count - 1 && k && k !== cols - 1) continue
      for (let i = 0; i < lines.length; i++) {
        let str = lines[i]
        const x = 24 + k * (width + gap) + down((width - measure(str, f) * s) / 2)
        rows.push(position(str, s, x, 24 + fmt((j * (h - height)) / (count - 1)) + down(s * (asc + i * lead))))
      }
    }
  }
  let inset = width + gap + 1
  return { kind: "grid", box: [24 + inset, 24 + dy, 352 - 2 * inset, h - 2 * dy], lines: rows }
}

// Full headings with smaller upright stacks on the sides.
function stack({ title, f, seed, h }) {
  const list = tokens(title, f, false)
  const pad = sidePadding(title, f)
  const [asc, desc] = extent(title, f)
  const lead = Math.max(asc + desc + 0.068, 0.945)
  const tw = 352
  const gap = 13
  let best
  for (let w = 60; w <= 106; w += 2) {
    for (let ts = 105; ts >= 25; ts -= 1) {
      const tn = countLines(list, f, tw / ts - pad)
      const th = ts * (asc + desc + (tn - 1) * lead)
      if (th > h * 0.29) continue
      const hh = h - 2 * (th + gap)
      for (let z = 47; z >= 22; z -= 0.5) {
        const n = countLines(list, f, w / z - pad)
        const zH = z * (asc + desc + lead * (n - 1))
        if (zH > hh) continue
        const times = Math.floor((hh + 6) / (zH + 6))
        const score =
          (ts * 0.5 + z * 1.25) *
          Math.pow((352 - 2 * w - 2 * gap) / 178, 0.24) *
          Math.pow(hh / 220, 0.34) *
          Math.pow((zH * times + 6 * (times - 1)) / hh, 0.29)
        if (!best || score > best.score) best = { w, ts, th, hh, z, zH, times, score }
        break
      }
    }
  }
  if (!best || best.z < 23 || best.times < 2) return spin({ title, f, seed, h })
  const { w, ts, th, hh, z, zH, times } = best
  const top = balance(list, f, tw / ts - pad),
    side = balance(list, f, w / z - pad)
  const rows = []

  for (let i = 0; i < 2; i++) {
    centered(rows, top, f, ts, 24, 24 + (h - th) * i, tw, 0, asc, lead)
    for (let j = 0; j < times; j++)
      centered(
        rows,
        side,
        f,
        z,
        24 + (352 - w) * i,
        24 + th + gap + down((j * (hh - zH)) / (times - 1)),
        w,
        0,
        asc,
        lead,
      )
  }
  return { kind: "stack", lines: rows, box: [24 + w + gap, 24 + th + gap, 352 - 2 * (w + gap), hh] }
}

// Repeat the title on each of four edges. Keep the bottom line upright.
function spin({ title, f, seed, h }) {
  const total = measure(title, f)

  const list = tokens(title, f, false)
  const pad = sidePadding(title, f)
  const [asc, desc] = extent(title, f)
  const lead = Math.max(asc + desc + 0.055, 0.948)
  const gap = 13
  let best
  for (let ts = 107; ts >= 16; ts -= 0.5) {
    const tn = countLines(list, f, 352 / ts - pad)
    const th = ts * (asc + desc + (tn - 1) * lead)
    if (th > h * 0.29) continue
    const hh = h - 2 * (th + gap)
    for (let z = Math.min(ts, 91); z >= 21; z -= 0.5) {
      const n = countLines(list, f, hh / z - pad)
      const sz = z * (asc + desc + lead * (n - 1))
      if (sz > 94) continue
      const V = (total + pad) * z
      const times = Math.max(1, Math.floor((hh + gap) / (V + gap)))
      const score =
        (ts * 0.58 + z * 0.78) *
        Math.pow((352 - 2 * sz - 2 * gap) / 178, 0.2) *
        Math.pow(hh / 220, 0.28) *
        Math.pow((total * ts) / (tn * 352), 0.5) *
        Math.pow((V * times + gap * (times - 1)) / (hh * n), 0.36)
      if (!best || score > best.score) best = { sz, ts, th, hh, z, n, V, times, score }
    }
  }
  if (!best || best.z < 21 || best.ts < 25 || best.n > 2) return book({ title, f, seed, h })
  const { sz, ts, th, hh, z, V, times } = best
  const top = balance(list, f, 352 / ts - pad),
    side = balance(list, f, hh / z - pad)
  const rows = []
  for (let i = 0; i < 2; i++) {
    centered(rows, top, f, ts, 24, 24 + (h - th) * i, 352, 0, asc, lead)
    for (let j = 0; j < times; j++) {
      const step = times === 1 ? hh : V,
        shift = times === 1 ? 0 : down((j * (hh - V)) / (times - 1))
      centered(
        rows,
        side,
        f,
        z,
        i ? 376 : 24,
        24 + th + gap + (i ? shift : hh - shift),
        step,
        i ? 90 : -90,
        asc,
        lead,
      )
    }
  }
  const inset = sz + gap
  return { kind: "sides", lines: rows, box: [24 + inset, 24 + th + gap, 352 - 2 * inset, hh] }
}

// Pair short phrases when the title has a clean break.
function split({ title, f, seed, h }) {
  const words = title.split(" ")
  let data
  const pad = sidePadding(title, f),
    gap = 14
  const total = measure(title, f)
  for (let k = 1; k < words.length; k++) {
    const seg = [words.slice(0, k).join(" "), words.slice(k).join(" ")]
    const widths = seg.map((t) => measure(t, f))
    const fraction = widths[0] / total
    if (fraction < 0.32 || fraction > 0.66) continue
    if (Math.min(...widths) < 0.56 * Math.max(...widths)) continue
    const list = seg.map((t) => tokens(t, f, false))
    const ext = seg.map((t) => extent(t, f))
    const lead = ext.map(([a, b]) => Math.max(a + b + 0.055, 0.943))
    const height = (ns, z) => ns.map((n, i) => z * (ext[i][0] + ext[i][1] + lead[i] * (n - 1)))
    const good = /^(a|the|of|on|and|to|for|from|that|an|with)$/i.test(words[k - 1]) ? 0.92 : 1
    for (let ts = 86; ts >= 18; ts -= 0.5) {
      const tn = list.map((l) => countLines(l, f, 352 / ts - pad))
      const th = height(tn, ts)
      const hh = h - th[0] - th[1] - gap * 2
      if (hh < h * 0.5) continue
      // Find the largest fitting side in half-point increments.
      let lo = 32,
        hi = Math.min(ts, 78) * 2,
        fitting
      while (lo <= hi) {
        const mid = (lo + hi) >> 1,
          z = mid / 2
        const sn = list.map((l) => countLines(l, f, hh / z - pad))
        const sz = height(sn, z)
        const ww = 352 - sz[0] - sz[1] - gap * 2
        if (ww < 153) {
          hi = mid - 1
          continue
        }
        lo = mid + 1
        fitting = { z, sn, sz, ww }
      }
      if (fitting) {
        const { z, sn, sz, ww } = fitting
        const score =
          good *
          (ts * 0.6 + z * 0.7) *
          Math.pow(ww / 220, 0.19) *
          Math.pow(hh / 250, 0.24) *
          Math.pow(((widths[0] + widths[1]) * ts) / ((tn[0] + tn[1]) * 352), 0.28) *
          Math.pow(((widths[0] + widths[1]) * z) / ((sn[0] + sn[1]) * hh), 0.32)
        if (!data || score > data.score) data = { ts, z, th, sz, hh, ww, tn, sn, ext, score, seg }
      }
      if (data && data.ts - ts > 12) break
    }
  }
  if (!data || Math.max(...data.sn, ...data.tn) > 1 || data.z < 25) return spin({ title, f, seed, h })
  const { ts, z, th, sz, hh, ww, ext, seg } = data
  const rows = []

  for (let i = 0; i < 2; i++) {
    centered(rows, [seg[i]], f, ts, 24, 24 + i * (h - th[1]), 352, 0, ext[i][0], 0)
    centered(rows, [seg[i]], f, z, i ? 376 : 24, 24 + th[0] + gap + (i ? 0 : hh), hh, i ? 90 : -90, ext[i][0], 0)
  }
  return { kind: "paired phrases", lines: rows, box: [24 + sz[0] + gap, 24 + th[0] + gap, ww, hh] }
}

// If four copies read too small, keep just the horizontal ones.
function book({ title, f, h }) {
  const heading = projectHead(title, f, Math.min(h * 0.325, 139))
  const g = 16
  const [x, y, w, z] = [24, 24 + heading.h + g, 352, h - 2 * (heading.h + g)]
  const top = heading.draw(23, 24)
  const bottom = heading.draw(23, y + z + g)
  return { box: [x, y, w, z], lines: [...top, ...bottom], kind: "bookends" }
}

// One in three seeds repeats the project title around the perimeter.
function plan(seed, title, credit) {
  if (seed % 3 !== 1) return planMount(seed, title, credit)
  const key = Math.floor(seed / 3),
    face = (key % 3) + 1,
    k = Math.floor(key / 3),
    width = measure(title, face)
  const fn =
    width <= 2.3
      ? patch
      : width < 5.2 && k % 2 === 0
        ? stack
        : width > 5.5 && width < 15 && k % 2 === 0
          ? split
          : width > 34
            ? book
            : spin
  return { face, ...fn({ title, f: face, seed: key, h: 424 - credit.extra }) }
}

const punctuation = "‘’“”–—…€™•"
function code(char) {
  const special = punctuation.indexOf(char)
  return special < 0 ? char.codePointAt(0) : 128 + special
}
function covered(text) {
  return !/[^\x20-\x7E\xA0-\xAC\xAE-\xFF‘’“”–—…€™•]/u.test(text)
}

function transform({ x, y, angle }) {
  return "translate(" + fmt(x) + " " + fmt(y) + ")" + (angle ? " rotate(" + angle + ")" : "")
}

// Only an unsupported field needs a viewer font. User strings enter XML
// through text nodes only, never through attributes, IDs, or path data.
function native(lines, face) {
  const style = (size) => ' font-size="' + size + '" letter-spacing="' + fmt(size * tracking[face]) + '"'
  const weight = face === 1 ? ' font-weight="bold"' : face === 3 ? ' font-style="italic"' : ""
  const base = lines[0].size
  const content = lines
    .map((line) => {
      const pos = line.angle
        ? ' transform="' + transform(line) + '"'
        : ' x="' + fmt(line.x) + '" y="' + fmt(line.y) + '"'
      return "<text" + pos + (base === line.size ? "" : style(line.size)) + ">" + escaped(line.text) + "</text>"
    })
    .join("")
  return (
    "<g" +
    (face ? ' id="type"' : "") +
    ' font-family="' +
    (face < 2 ? sans : serif) +
    '"' +
    weight +
    style(base) +
    ">" +
    content +
    "</g>"
  )
}

function outline() {
  const defs = new Map(),
    groups = new Map()
  function letters(text, face) {
    let pen = 0,
      result = "",
      prev = {}
    const gap = [31, 52, 43, 43, 0][face]
    for (const char of text) {
      const cp = code(char),
        key = face * 256 + cp,
        tag = "p" + key
      const [width, path, pairs] = glyphs[key]
      if (path && !defs.has(tag)) defs.set(tag, '<path id="' + tag + '" d="' + path + '"/>')
      pen += 1000 * (prev[cp] || 0)
      if (cp !== 32) result += '<use xlink:href="#' + tag + '" x="' + pen / 1000 + '"/>'
      pen += 1000 * width - 2048 * gap
      prev = pairs
    }
    return result
  }
  function draw(line, face, repeat = false) {
    const scale = round((line.size * 1e9) / 2048) / 1e9
    const start = ' transform="' + transform(line) + " scale(" + scale + " -" + scale + ')"'
    if (!repeat) return "<g" + start + ">" + letters(line.text, face) + "</g>"
    if (!groups.has(line.text)) {
      const tag = "l" + groups.size
      groups.set(line.text, tag)
      defs.set(tag, '<g id="' + tag + '">' + letters(line.text, face) + "</g>")
    }
    return '<use xlink:href="#' + groups.get(line.text) + '"' + start + "/>"
  }
  return { draw, defs }
}

function edition(id, draw) {
  if (!id) return ""
  const rows = id.length <= 10 ? 1 : id.length <= 24 ? 2 : id.length <= 45 ? 3 : 4
  const cols = Math.ceil(id.length / rows)
  const size = Math.min(17, Math.floor(23 / rows), Math.floor(56000 / (61 * cols)) / 10)
  return Array.from({ length: rows }, (_, i) => {
    const text = id.slice(i * cols, (i + 1) * cols)
    return draw(
      position(text, size, 376 - down((size * 1229 * text.length) / 2048), 491 - (rows - i - 1) * (size + 1)),
      4,
    )
  }).join("")
}

function mount(box, repeat) {
  const [x, y, w, h] = box
  const size = fmt(repeat ? Math.min(w, h) * 0.175 : Math.max(24, Math.min(w, h) * 0.17))
  const d = [
    [x, y, 1, 1],
    [x + w, y, -1, 1],
    [x, y + h, 1, -1],
    [x + w, y + h, -1, -1],
  ]
    .map(
      ([a, b, u, v]) => "M" + fmt(a) + " " + fmt(b) + "h" + u * size + "L" + fmt(a) + " " + fmt(b + v * size) + "Z",
    )
    .join("")
  return '<path id="mount" data-box="' + box.map(fmt).join(" ") + '" d="' + d + '"/>'
}

/** @param {string} title @param {string} artist @param {string} id @param {number} [seed] */
export function tokenPreview(title, artist, id, seed = 32) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new RangeError("Expected a uint32 design seed")
  title = clean(title, 100, "Untitled")
  artist = clean(artist, 72, "")
  id = numberOf(id)
  const credit = author(artist)
  const { face, box, lines, kind } = plan(seed, title, credit)
  const repeat = Boolean(kind)
  const { draw, defs } = outline()
  const art = covered(title) ? lines.map((line) => draw(line, face, repeat)).join("") : native(lines, face)
  const byline = credit.lines.map((text, i) =>
    position(text, credit.size, 24, 492 - credit.extra + i * credit.step),
  )
  const creditArt = covered(artist) ? byline.map((line) => draw(line, 0)).join("") : native(byline, 0)
  const number = edition(id, draw)
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="1560" viewBox="0 0 400 520" role="img">' +
    "<title>" +
    escaped((artist ? artist + " · " : "") + title + (id ? " " + id : "")) +
    "</title>" +
    "<defs>" +
    [...defs.values()].join("") +
    "</defs>" +
    '<rect width="400" height="520" fill="' +
    paper +
    '"/><g fill="' +
    ink +
    '">' +
    mount(box, repeat) +
    art +
    '<g id="footer">' +
    creditArt +
    number +
    "</g></g></svg>"
  )
}
