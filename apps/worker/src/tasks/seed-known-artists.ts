/**
 * Heartbeat for the `known_artists` view + one-shot onboarding for
 * newly-discovered artists.
 *
 * The view itself is defined in migration 011 (refresh on the day we
 * switch to a materialized version). This task is also responsible for
 * detecting artists who have JUST joined the set and firing a one-shot
 * Path B (mints-to-artist) scan for them — the scheduled scan-manifold
 * task no longer runs Path B on every tick to avoid the per-artist
 * Alchemy polling cost.
 *
 * Marker for "Path B has been run for this artist": a row in
 * worker_cursors with task='scan-manifold' and scope='$artist:mints-to'.
 * A completed scan writes a cursor even if the wallet has no qualifying
 * work. An incomplete or failed scan remains eligible for retry.
 *
 * Cap enqueued artists per tick so a sudden burst (e.g. operator adds
 * 50 manual seeds at once) doesn't overrun the worker's refresh queue.
 */
import { sql } from "../db.ts"
import { pendingMintScans } from "../scanners/manifold.ts"
import { enqueueRefreshArtist, type TaskResult } from "../scheduler.ts"

const ONBOARD_PER_TICK = 5
let lastAttempted = ""

export async function seedKnownArtists(): Promise<TaskResult> {
  const rows = (await sql`SELECT COUNT(*)::int AS n FROM known_artists`) as Array<{ n: number }>
  const n = rows[0]?.n ?? 0

  // Rotate past failures so five persistently failing scans cannot block
  // every other wallet. A restart only resets the order, not completion.
  const newArtists = await pendingMintScans(sql, lastAttempted, ONBOARD_PER_TICK)
  lastAttempted = newArtists.at(-1)?.address ?? ""

  let enqueued = 0
  for (const r of newArtists) {
    if (enqueueRefreshArtist(r.address)) enqueued++
  }
  if (enqueued > 0) {
    console.log(`[seed-known-artists] enqueued ${enqueued} new artist(s) for first-time Path B scan`)
  }

  return { scopeCount: n, rpcCalls: 0, rowsWritten: enqueued }
}
