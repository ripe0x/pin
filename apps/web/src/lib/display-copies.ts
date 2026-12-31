import { createHash } from "node:crypto"
import { deadline } from "./deadline"

/**
 * The last good copy of public pages, kept outside Postgres.
 *
 * A page that has been shown once keeps showing its artwork, title and artist
 * while the database is slow or down, on any instance and after a deploy.
 *
 * Only put things here that are still true when they are old: artwork, titles,
 * authorship. Bids, prices, owners, permissions and anything a wallet acts on
 * must be read live. A caller that shows time-sensitive details next to the
 * artwork checks `at` before showing them.
 *
 * A loader must throw when its source is unavailable. Whatever it returns is
 * treated as true and replaces the previous copy, including a "gone" result.
 */
export type Shown<T> = {
  value: T
  /** When the source was read, in ms. */
  at: number
  /** Known to be out of date: ask the source first, but keep as a fallback. */
  expired?: true
}

type Policy<T> = {
  /** Serve without checking the source. */
  freshMs: number
  /** Serve, and refresh for the next visitor. Older copies wait for the source. */
  staleMs: number
  /** How long a visitor waits for the source before getting the older copy. */
  waitMs: number
  /**
   * Return false to show a result once without keeping it. `replaces` is true
   * when an earlier copy exists, which stays in use if this one is not kept.
   */
  keep?: (value: T, replaces: boolean) => boolean
}

export type DisplayBackend = {
  get(key: string): Promise<string | null>
  set(key: string, body: string): Promise<void>
}

// Bump when a stored shape changes in a way older code cannot read.
const VERSION = "v1"
const STORE_WAIT_MS = 1_000
// A copy this old no longer stands in for the source.
const MAX_AGE_MS = 30 * 24 * 60 * 60_000
// With nothing to show, wait longer, but never for as long as a dead
// connection would keep the visitor.
const NO_COPY_WAIT_MS = 8_000
// After a failure, visitors with a copy to show skip the wait for a moment.
const COOLDOWN_MS = 5_000

type Runtime = {
  backend: () => Promise<DisplayBackend>
  /** Keep work alive after the response is sent. */
  background: (work: Promise<unknown>) => void
}

export function createDisplay({ backend, background }: Runtime) {
  const inFlight = new Map<string, Promise<Shown<unknown>>>()
  // Per copy, so one page that keeps failing cannot hold the others back.
  const coolUntil = new Map<string, number>()
  const within = <T>(work: Promise<T>, ms: number) => deadline(work, ms, background)

  async function display<T>(
    name: string,
    load: () => Promise<T>,
    policy: Policy<T>,
  ): Promise<Shown<T>> {
    const key = `${VERSION}:${name}`
    const held = await read<T>(key)
    const age = held ? Date.now() - held.at : Infinity
    if (held && !held.expired && age < policy.freshMs) return held
    const cooling = Date.now() < (coolUntil.get(key) ?? 0)
    if (held && !held.expired && age < policy.staleMs) {
      if (!cooling) {
        background(refresh(key, load, policy, true).catch(() => undefined))
      }
      return held
    }
    const usable = held && age < MAX_AGE_MS ? held : null
    if (usable && cooling) return usable
    const next = refresh(key, load, policy, !!held)
    if (!usable) return within(next, NO_COPY_WAIT_MS)
    return within(next, policy.waitMs).catch(() => usable)
  }

  /**
   * Something changed: the next visitor waits for the source. The copy stays as
   * a fallback, so clearing a cache during an outage cannot blank a page.
   */
  async function expireDisplay(name: string): Promise<void> {
    const key = `${VERSION}:${name}`
    // A read that started before the change must not be kept as current.
    inFlight.delete(key)
    const held = await read(key)
    if (held) await write(key, { ...held, expired: true })
  }

  function refresh<T>(key: string, load: () => Promise<T>, policy: Policy<T>, replaces: boolean): Promise<Shown<T>> {
    const running = inFlight.get(key) as Promise<Shown<T>> | undefined
    if (running) return running
    let work: Promise<Shown<T>> | undefined
    work = (async () => {
      // Stamp the start of the read: a slow read must not look newer than it is.
      const at = Date.now()
      try {
        const shown = { value: await load(), at }
        coolUntil.delete(key)
        // Skip a read that was overtaken by expireDisplay.
        const current = inFlight.get(key) === work
        if (current && (!policy.keep || policy.keep(shown.value, replaces))) await write(key, shown)
        return shown
      } catch (error) {
        if (coolUntil.size > 1_000) coolUntil.clear()
        coolUntil.set(key, Date.now() + COOLDOWN_MS)
        const { name, code } = (error ?? {}) as { name?: string; code?: string }
        console.warn("[display] source unavailable", { kind: key.split(":")[1], name, code })
        throw error
      }
    })()
    const started = work
    inFlight.set(key, started)
    const clear = () => { if (inFlight.get(key) === started) inFlight.delete(key) }
    started.then(clear, clear)
    return started
  }

  // The store is a safety net. When it fails too, the source alone decides.
  async function read<T>(key: string): Promise<Shown<T> | null> {
    try {
      const body = await within((await backend()).get(fileName(key)), STORE_WAIT_MS)
      if (!body) return null
      const shown = JSON.parse(body) as Shown<T>
      return typeof shown?.at === "number" && "value" in shown ? shown : null
    } catch (error) {
      warnStore("read", error)
      return null
    }
  }

  async function write(key: string, shown: Shown<unknown>): Promise<void> {
    try {
      await (await backend()).set(fileName(key), JSON.stringify(shown))
    } catch (error) {
      warnStore("write", error)
    }
  }

  function warnStore(action: string, error: unknown) {
    console.warn("[display] store unavailable", { action, name: (error as Error | null)?.name })
  }

  return { display, expireDisplay }
}

const fileName = (key: string) => createHash("sha256").update(key).digest("hex")
