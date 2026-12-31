import assert from "node:assert/strict"
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { createDisplay } from "./display-copies"

// Real files stand in for the store; each instance shares them like production
// instances share one store. The source is a value or a failure, never a mock
// of Postgres.
async function setup() {
  const dir = await mkdtemp(join(tmpdir(), "display-"))
  const late: Promise<unknown>[] = []
  let storeDown = false
  const instance = () => createDisplay({
    background: (work) => { late.push(work) },
    backend: async () => {
      if (storeDown) throw new Error("store down")
      return {
        get: (key) => readFile(join(dir, key), "utf8").catch(() => null),
        set: (key, body) => writeFile(join(dir, key), body),
      }
    },
  })
  const age = async (ms: number) => {
    for (const file of await readdir(dir)) {
      const shown = JSON.parse(await readFile(join(dir, file), "utf8"))
      await writeFile(join(dir, file), JSON.stringify({ ...shown, at: Date.now() - ms }))
    }
  }
  return { instance, age, settle: () => Promise.all(late), breakStore: (down: boolean) => { storeDown = down } }
}

const policy = { freshMs: 1_000, staleMs: 10_000, waitMs: 50 }
const down = async (): Promise<string> => { throw new Error("database down") }

test("a new instance shows the last good copy while the source is down", async () => {
  const { instance, age } = await setup()
  assert.equal((await instance().display("work", async () => "art", policy)).value, "art")
  for (const ms of [500, 5_000, 60_000, 20 * 86_400_000]) {
    await age(ms)
    const shown = await instance().display("work", down, policy)
    assert.equal(shown.value, "art")
    assert.ok(Date.now() - shown.at >= ms, "the copy admits its age")
  }
  await age(31 * 86_400_000)
  await assert.rejects(instance().display("work", down, policy), /database down/)
})

test("a failure is never stored, and recovery is immediate", async () => {
  const { instance, age } = await setup()
  await assert.rejects(instance().display("new", down, policy))
  assert.equal((await instance().display("new", async () => "art", policy)).value, "art")
  await age(60_000)
  await instance().display("new", down, policy)
  assert.equal((await instance().display("new", async () => "newer", policy)).value, "newer")
})

test("a slow source does not hold up a page that has a copy", async () => {
  const { instance, age, settle } = await setup()
  await instance().display("work", async () => "old", policy)
  await age(60_000)
  const start = performance.now()
  const slow = async () => { await sleep(300); return "new" }
  assert.equal((await instance().display("work", slow, policy)).value, "old")
  assert.ok(performance.now() - start < 200)
  await settle()
  await sleep(20)
  assert.equal((await instance().display("work", down, policy)).value, "new", "the late answer was kept")
})

test("a crowd causes one read", async () => {
  const { instance } = await setup()
  const { display } = instance()
  let reads = 0
  const load = async () => { reads++; await sleep(20); return "art" }
  await Promise.all(Array.from({ length: 50 }, () => display("work", load, policy)))
  assert.equal(reads, 1)
})

test("a burn replaces the artwork, and an incomplete result does not", async () => {
  const { instance, age } = await setup()
  const keep = (value: { gone?: boolean; art?: string }) => !!(value.gone || value.art)
  const show = (value: { gone?: boolean; art?: string }) =>
    instance().display("work", async () => value, { ...policy, keep }).then((shown) => shown.value)
  await show({ art: "x" })
  await age(60_000)
  assert.deepEqual(await show({}), {}, "shown once")
  assert.equal((await instance().display<{ art?: string }>("work", down as never, policy)).value.art, "x", "not kept")
  await show({ gone: true })
  assert.deepEqual((await instance().display("work", down as never, policy)).value, { gone: true })
})

test("expiring a copy asks the source first but survives an outage", async () => {
  const { instance } = await setup()
  const { display, expireDisplay } = instance()
  await display("shelf", async () => "before", policy)
  // A read that began before the change finishes after it.
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  await expireDisplay("shelf")
  assert.equal((await instance().display("shelf", down, policy)).value, "before")
  const overtaken = instance()
  const reading = overtaken.display("shelf", async () => { await gate; return "stale read" }, { ...policy, waitMs: 1_000 })
  await sleep(20)
  await overtaken.expireDisplay("shelf")
  release()
  await reading
  assert.equal((await instance().display("shelf", async () => "after", policy)).value, "after")
})

test("one failing page does not stop others refreshing", async () => {
  const { instance, age } = await setup()
  const { display } = instance()
  await display("bad", async () => "bad", policy)
  await display("good", async () => "old", policy)
  await age(60_000)
  await display("bad", down, policy)
  assert.equal((await display("good", async () => "new", policy)).value, "new")
})

test("with the store down too, the source alone decides", async () => {
  const { instance, breakStore } = await setup()
  await instance().display("work", async () => "art", policy)
  breakStore(true)
  assert.equal((await instance().display("work", async () => "live", policy)).value, "live")
  await assert.rejects(instance().display("work", down, policy), /database down/)
})

test("an unknown id leaves nothing behind, but a removal replaces its copy", async () => {
  const { instance, age, settle } = await setup()
  const keep = (row: string | null, replaces: boolean) => row !== null || replaces
  const read = (row: string | null) =>
    instance().display("share", async () => row, { ...policy, keep }).then((shown) => shown.value)
  let reads = 0
  const count = async () => { reads++; return null }
  await instance().display<string | null>("share", count, { ...policy, keep })
  await instance().display<string | null>("share", count, { ...policy, keep })
  assert.equal(reads, 2, "nothing was stored")
  assert.equal(await read("art"), "art")
  await age(60_000)
  assert.equal(await read(null), null)
  await settle()
  await age(60_000)
  assert.equal((await instance().display("share", down, policy)).value, null, "an outage does not bring it back")
})
