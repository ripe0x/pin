import assert from "node:assert/strict"
import { test } from "node:test"
import { compactWidth, score, turn, wideWidth } from "./poster.ts"

for (const landscape of [false, true]) {
  const name = landscape ? "wide" : "square"
  const poses = score(landscape)
  const width = landscape ? wideWidth : compactWidth

  test(`${name} poster keeps four separate corners on paper through the entire loop`, () => {
    assert.equal(poses.length, 9)
    for (let i = 0; i < poses.length; i++) {
      assert.deepEqual(turn(poses, i, 0), poses[i])
      assert.deepEqual(turn(poses, i, 1), poses[(i + 1) % poses.length])
      for (let j = 0; j <= 100; j++) {
        const { mount: { x, y, w, h, size } } = turn(poses, i, j / 100)
        assert.ok(x >= 0 && y >= 0 && x + w <= width + 1e-6 && y + h <= 1000 + 1e-6)
        assert.ok(size > 0 && 2 * size < Math.min(w, h))
      }
    }
  })

  test(`${name} opening letters do not touch on the way into the stack`, () => {
    for (let step = 0; step <= 100; step++) {
      const { letters } = turn(poses, 0, step / 100)
      for (const [i, a] of letters.entries()) {
        for (const b of letters.slice(i + 1)) {
          assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)
        }
      }
    }
  })
}
