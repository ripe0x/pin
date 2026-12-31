// Nine holds from the TBD film, recomposed for square and panoramic paper.
// Units are relative to a cap height of 1,000. The mount stays in the
// foreground so its moving edge can mask the type as it changes direction.
export const beatMs = 1750
export const turnMs = 610
export const wideWidth = 3200
export const compactWidth = 1000

type Stamp = {
  face: "T" | "B" | "D" | "sans" | "italic" | "roman"
  x: number
  y: number
  w: number
  h: number
  angle: number
  slide?: number
}
type Mount = { x: number; y: number; w: number; h: number; size: number }
export type Pose = { letters: Stamp[]; mount: Mount }

const stamp = (face: Stamp["face"], x: number, y: number, w: number, h: number, angle = 0): Stamp =>
  ({ face, x, y, w, h, angle })
const mount = (x: number, y: number, w: number, h: number, size: number): Mount =>
  ({ x, y, w, h, size })

function typeFrame(width: number, wide: boolean) {
  const columns = wide ? 7 : 4
  const rows = wide ? 6 : 9
  const dx = width / columns
  const dy = 1000 / rows
  const gutter = dy * .16
  const letters: Stamp[] = []
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      if (row && row < rows - 1 && col && col < columns - 1) continue
      letters.push(stamp("italic", col * dx + gutter * col / (columns - 1),
        row * dy + gutter * row / (rows - 1), dx - gutter, dy - gutter))
    }
  }
  return { letters, mount: mount(dx, dy, width - 2 * dx, 1000 - 2 * dy, wide ? 119 : 87) }
}

export function score(wide: boolean): Pose[] {
  const w = wide ? wideWidth : compactWidth
  const column = wide ? 905 : 625
  const rows = wide ? 3 : 4
  const count = wide ? 5 : 3
  const rowH = wide ? 213 : 108
  return [
    wide ? {
      letters: [stamp("T", 0, 0, 701, 1000), stamp("B", 774, 0, 724, 1000), stamp("D", 1580, 0, 730, 1000)],
      mount: mount(2430, 0, 770, 1000, 151),
    } : {
      letters: [stamp("T", 12, 0, 399, 469), stamp("B", 581, 0, 415, 469), stamp("D", 0, 531, 418, 469)],
      mount: mount(540, 531, 460, 469, 94),
    },
    {
      letters: [stamp("T", 5, 0, 253, 299), stamp("B", 0, 350, 263, 299), stamp("D", 0, 701, 266, 299)],
      mount: mount(338, 0, w - 338, 1000, wide ? 191 : 122),
    },
    {
      letters: Array.from({ length: rows }, (_, i) =>
        stamp("italic", w - column, i * (1000 / rows + 8), column, 1000 / rows - 8 * (rows - 1))),
      mount: mount(0, 0, w - column - 62, 1000, wide ? 165 : 62),
    },
    {
      letters: [stamp("italic", w - 323, 881, 323, 119)],
      mount: mount(0, 0, w, 826, 163),
    },
    typeFrame(w, wide),
    wide ? {
      letters: [stamp("italic", 890, 140, 2310, 860)],
      mount: mount(0, 0, 720, 720, 134),
    } : {
      letters: [stamp("italic", 0, 632, 1000, 368)],
      mount: mount(0, 0, 395, 395, 81),
    },
    {
      letters: Array.from({ length: count }, (_, i) =>
        stamp("roman", (w + 40) / count * i, 0, (w + 40) / count - 40, rowH)),
      mount: mount(0, rowH + 59, w, 941 - rowH, 174),
    },
    {
      letters: [stamp("roman", -327, 327, 1000, 346, -90)],
      mount: mount(442, 0, w - 442, wide ? 1000 : 687, wide ? 176 : 91),
    },
    wide ? {
      letters: [stamp("sans", 937, 0, 2263, 1000)],
      mount: mount(0, 0, 818, 1000, 152),
    } : {
      letters: [stamp("sans", 0, 647, 1000, 353)],
      mount: mount(0, 0, 1000, 566, 111),
    },
  ]
}

function ease(t: number) {
  if (t <= 0) return 0
  if (t >= 1) return 1
  return t < .5 ? 8 * t ** 4 : 1 - 8 * (1 - t) ** 4
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t

export function turn(poses: Pose[], index: number, time: number): Pose {
  const a = poses[index]
  const b = poses[(index + 1) % poses.length]
  if (time <= 0) return a
  if (time >= 1) return b
  const t = ease(time)
  const from = a.mount, to = b.mount
  const frame = mount(mix(from.x, to.x, t), mix(from.y, to.y, t),
    mix(from.w, to.w, t), mix(from.h, to.h, t), mix(from.size, to.size, t))
  // The three opening letters travel independently into their upright stack.
  if (index === 0) {
    const slide = ease((time - .16) / .83)
    frame.x = mix(from.x, to.x, slide)
    frame.w = mix(from.w, to.w, slide)
    return { mount: frame, letters: a.letters.map((v, i) => {
      const next = b.letters[i]
      const k = ease((time - [0, .06, .02][i]) / .78)
      return stamp(v.face, mix(v.x, next.x, slide), mix(v.y, next.y, k), mix(v.w, next.w, k), mix(v.h, next.h, k))
    }) }
  }
  // The last and first wide posters are two ends of the same strip.
  if (index === 8 && from.w < 1000) {
    return { mount: frame, letters: [
      ...a.letters.map(v => ({ ...v, x: v.x + frame.x + frame.w - from.w })),
      ...b.letters.map(v => ({ ...v, x: v.x + frame.x - to.x })),
    ] }
  }
  // The first word tips onto its spine. Pin the rotated bounding box
  // to the top left, then lengthen it after the aperture has moved away.
  if (index === 6) {
    const v = a.letters[0]
    const k = ease((time - .18) / .6)
    const growth = ease((time - .54) / .46)
    const w = mix(mix(v.w, 350, ease(time / .5)), 1000, growth)
    const h = mix(mix(v.h, 119, ease(time / .5)), 346, growth)
    const angle = k * Math.PI / 2
    const x = (w * Math.cos(angle) + h * Math.sin(angle) - w) / 2
    const y = (h * Math.cos(angle) + w * Math.sin(angle) - h) / 2
    const opening = ease(time / .63)
    frame.x = to.x * opening
    frame.w = mix(from.w, to.w, opening)
    frame.y = mix(from.y, to.y, growth)
    frame.h = mix(from.h, to.h, growth)
    return { mount: frame, letters: [
      stamp("roman", x, y, w, h, -90 * k),
      ...a.letters.slice(1).map((word, i) => ({ ...word, slide: -ease((time - i * .04) / .32) })),
    ] }
  }
  // On three consecutive cuts the same lower right italic stays printed.
  // Once the last repeated word is alone it grows into the main title.
  if (index >= 2 && index <= 4) {
    const origin = a.letters[a.letters.length - 1], end = b.letters[b.letters.length - 1]
    const k = index === 3 ? ease(time / .6) : index === 4 ? ease((time - .33) / .67) : t
    const anchor = stamp("italic", mix(origin.x, end.x, k), mix(origin.y, end.y, k),
      mix(origin.w, end.w, k), mix(origin.h, end.h, k))
    const out = a.letters.slice(0, -1).map((v, i) => index === 2
      ? { ...v, x: v.x - v.w * ease((time - i * .06) * 1.55) }
      : { ...v, slide: -ease((time - .25 * i / a.letters.length) / .36) })
    const copies = b.letters.slice(0, -1).map((v, i) =>
      ({ ...v, slide: 1 - ease((time - .29 - .33 * (1 - i / b.letters.length)) / .38) }))
    return { mount: frame, letters: [...out, ...copies, anchor] }
  }
  const out = a.letters.map((v, i) => {
    const k = ease((time - .16 * i / a.letters.length) / .4)
    if (index === 1 || index === 7) return { ...v, x: v.x - k * 360 }
    return { ...v, slide: -k }
  })
  const incoming = b.letters.map((v, i) => {
    const k = ease((time - .34 - .22 * i / b.letters.length) / .44)
    if (index === 1) return { ...v, x: v.x + v.w * (1 - k) }
    return { ...v, slide: 1 - k }
  })
  return { mount: frame, letters: [...out, ...incoming] }
}
