/**
 * Single-process task scheduler.
 *
 * One in-memory `Map<TaskName, RunState>` tracks per-task dedup + lag.
 * Tasks self-pace via setInterval; each one acquires its slot, runs the
 * body, releases. Long-running tasks don't block other tasks because each
 * task has its own interval and `running` flag.
 *
 * Why no Redis/BullMQ: at this scale (~hundreds of artists, low-tens of
 * tasks, hours of slack across cadences), in-memory dedup is sufficient
 * and saves an entire service. Revisit if the worker can't keep up;
 * symptom will be `worker_iterations.duration_ms` climbing past the
 * task's own interval.
 */
import { sql } from "./db.ts"
import { INDEXER_SCHEMA } from "./indexer-schema.ts"
import { seedKnownArtists } from "./tasks/seed-known-artists.ts"
import { warmContractIdentity } from "./tasks/warm-contract-identity.ts"
import { warmEns } from "./tasks/warm-ens.ts"
import { warmMetadata } from "./tasks/warm-metadata.ts"
import { scanFndCollections } from "./tasks/scan-fnd-collections.ts"
import { scanFndShared } from "./tasks/scan-fnd-shared.ts"
import { scanMintClones } from "./tasks/scan-mint-clones.ts"
import { scanTlClones } from "./tasks/scan-tl-clones.ts"
import { scanManifold } from "./tasks/scan-manifold.ts"
import { scanTokenTransfers } from "./tasks/scan-token-transfers.ts"
import { ponderDriftCheck } from "./tasks/ponder-drift-check.ts"
import { refreshArtist } from "./tasks/refresh-artist.ts"
import { refreshToken } from "./tasks/refresh-token.ts"
import { scan1155Stats } from "./tasks/scan-1155-stats.ts"
import { scanSrv2ActiveAuctions } from "./tasks/scan-srv2-active-auctions.ts"
import { scanTlActiveAuctions } from "./tasks/scan-tl-active-auctions.ts"
import { scanPndAuctionTokens } from "./tasks/scan-pnd-auction-tokens.ts"
import { probeCidAvailability } from "./tasks/probe-cid-availability.ts"
import { captureCollectionMedia } from "./tasks/capture-collection-media.ts"
import { refreshWorksDirectory } from "./tasks/refresh-works-directory.ts"
import { deriveTokenMedia } from "./tasks/derive-token-media.ts"
import { warmPages } from "./tasks/warm-pages.ts"

type TaskName =
  | "seed-known-artists"
  | "warm-contract-identity"
  | "warm-ens"
  | "warm-metadata"
  | "scan-fnd-collections"
  | "scan-fnd-shared"
  | "scan-mint-clones"
  | "scan-tl-clones"
  | "scan-manifold"
  | "scan-token-transfers"
  | "scan-1155-stats"
  | "scan-srv2-active-auctions"
  | "scan-tl-active-auctions"
  | "scan-pnd-auction-tokens"
  | "probe-cid-availability"
  | "ponder-drift-check"
  | "capture-collection-media"
  | "derive-token-media"
  | "refresh-works-directory"
  | "warm-pages"

export type TaskResult = {
  rpcCalls?: number
  rowsWritten?: number
  scopeCount?: number
}

type Task = {
  name: TaskName
  intervalMs: number
  fn: () => Promise<TaskResult>
  dependsOnPonder?: boolean
}

const MIN = 60_000
const tasks: Task[] = [
  { name: "seed-known-artists",    intervalMs: 60 * MIN, fn: seedKnownArtists },
  { name: "warm-contract-identity",intervalMs: 10 * MIN, fn: warmContractIdentity, dependsOnPonder: true },
  { name: "warm-ens",              intervalMs: 10 * MIN, fn: warmEns,              dependsOnPonder: true },
  { name: "warm-metadata",         intervalMs: 5  * MIN, fn: warmMetadata },
  { name: "scan-fnd-collections",  intervalMs: 10 * MIN, fn: scanFndCollections,   dependsOnPonder: true },
  { name: "scan-fnd-shared",       intervalMs: 10 * MIN, fn: scanFndShared,        dependsOnPonder: true },
  { name: "scan-mint-clones",      intervalMs: 10 * MIN, fn: scanMintClones,       dependsOnPonder: true },
  { name: "scan-tl-clones",        intervalMs: 10 * MIN, fn: scanTlClones,         dependsOnPonder: true },
  { name: "scan-manifold",         intervalMs: 30 * MIN, fn: scanManifold,         dependsOnPonder: true },
  { name: "scan-token-transfers",      intervalMs: 5  * MIN, fn: scanTokenTransfers },
  { name: "scan-1155-stats",           intervalMs: 30 * MIN, fn: scan1155Stats },
  { name: "scan-srv2-active-auctions", intervalMs: 5  * MIN, fn: scanSrv2ActiveAuctions },
  { name: "scan-tl-active-auctions",   intervalMs: 5  * MIN, fn: scanTlActiveAuctions },
  { name: "scan-pnd-auction-tokens",   intervalMs: 15 * MIN, fn: scanPndAuctionTokens, dependsOnPonder: true },
  // Probe public IPFS gateways for known-artists' CIDs. Free public
  // endpoints, separate cost line from Alchemy. 10 min is plenty —
  // pin churn is slow and the table is content-addressed (so once a
  // CID is probed it stays probed for RETRY_AFTER_DAYS).
  { name: "probe-cid-availability",    intervalMs: 10 * MIN, fn: probeCidAvailability },
  { name: "ponder-drift-check",        intervalMs: 60 * MIN, fn: ponderDriftCheck },
  // PND Surface System media capture (SVG rasterize only, v1). The task
  // reads Ponder's collections/collection_tokens tables and keeps its own
  // schema/deploy gates; scheduler gating avoids starting it before Ponder
  // is ready. Generous interval: capture is not time-sensitive, and each
  // run is bounded by CAPTURE_BATCH_SIZE.
  { name: "capture-collection-media", intervalMs: 10 * MIN, fn: captureCollectionMedia, dependsOnPonder: true },
  { name: "derive-token-media", intervalMs: MIN, fn: deriveTokenMedia, dependsOnPonder: true },
  { name: "refresh-works-directory", intervalMs: 5 * MIN, fn: refreshWorksDirectory, dependsOnPonder: true },
  { name: "warm-pages", intervalMs: MIN, fn: warmPages },
]

const runState = new Map<TaskName, { running: boolean; lastRun: Date | null }>()
let lastTickAt: Date | null = null

// Refresh-artist HTTP jobs queue. Single-flight per address.
const refreshQueue = new Set<string>()
const refreshInFlight = new Set<string>()

// Refresh-token HTTP jobs queue. Single-flight per `contract:tokenId`.
const refreshTokenQueue = new Set<string>()
const refreshTokenInFlight = new Set<string>()

export function getLastTickAt(): Date | null {
  return lastTickAt
}

export function getTaskStats(): Record<string, { running: boolean; lastRun: string | null }> {
  const out: Record<string, { running: boolean; lastRun: string | null }> = {}
  for (const [k, v] of runState) {
    out[k] = { running: v.running, lastRun: v.lastRun?.toISOString() ?? null }
  }
  return out
}

export function enqueueRefreshArtist(address: string): boolean {
  const lower = address.toLowerCase()
  if (refreshInFlight.has(lower) || refreshQueue.has(lower)) return false
  refreshQueue.add(lower)
  return true
}

export function enqueueRefreshToken(contract: string, tokenId: string): boolean {
  const key = `${contract.toLowerCase()}:${tokenId}`
  if (refreshTokenInFlight.has(key) || refreshTokenQueue.has(key)) return false
  refreshTokenQueue.add(key)
  return true
}

let ponderReadyCached = false

async function isPonderReady(): Promise<boolean> {
  if (ponderReadyCached) return true
  try {
    const rows = (await sql.unsafe(
      `SELECT value FROM ${INDEXER_SCHEMA}._ponder_meta WHERE key = 'app' LIMIT 1`,
    )) as Array<{ value: { is_ready?: number } }>
    const ready = rows[0]?.value?.is_ready === 1
    if (ready) ponderReadyCached = true
    return ready
  } catch {
    return false
  }
}

let lastPruneAt = 0
const PRUNE_INTERVAL_MS = 24 * 60 * 60_000
const RETENTION_DAYS = 30

async function pruneIterations(): Promise<void> {
  if (Date.now() - lastPruneAt < PRUNE_INTERVAL_MS) return
  lastPruneAt = Date.now()
  try {
    const result = await sql.unsafe(
      `DELETE FROM worker_iterations WHERE finished_at < NOW() - INTERVAL '${RETENTION_DAYS} days'`,
    )
    if (result.count > 0) {
      console.log(`[worker.audit] pruned ${result.count} iterations older than ${RETENTION_DAYS}d`)
    }
    // The web's L2 cache overwrites a stale row only when the same key is
    // read again, so keys nobody revisits would otherwise stay forever.
    const cache = await sql.unsafe(
      `DELETE FROM cache_entries WHERE expires_at < NOW() - INTERVAL '1 day'`,
    )
    if (cache.count > 0) {
      console.log(`[worker.audit] pruned ${cache.count} expired cache_entries`)
    }
  } catch (err) {
    console.error("[worker.audit] prune failed:", err)
  }
}

/**
 * When each task first runs, in ms after startup, spread over five minutes.
 * Intervals are measured from there, so tasks with the same interval stay
 * apart for good instead of starting together every five minutes.
 */
export function startOffsets(count: number, spreadMs = 5 * MIN): number[] {
  return Array.from({ length: count }, (_, i) => Math.round((i * spreadMs) / count))
}

async function runTask(task: Task): Promise<void> {
  const state = runState.get(task.name)
  if (state?.running) return
  if (task.dependsOnPonder && !(await isPonderReady())) {
    // Indexer not ready yet — silently skip, next tick will retry.
    return
  }

  runState.set(task.name, { running: true, lastRun: state?.lastRun ?? null })
  const startedAt = new Date()
  let ok = true
  let error: string | null = null
  let result: TaskResult = {}

  try {
    result = await task.fn()
  } catch (err) {
    ok = false
    error = (err as Error).message
    console.error(`[worker.${task.name}] error:`, err)
  }

  const finishedAt = new Date()
  runState.set(task.name, { running: false, lastRun: finishedAt })
  lastTickAt = finishedAt

  // Audit log; powers /metrics and weekly cost-invariant checks.
  await sql`
    INSERT INTO worker_iterations
      (task, started_at, finished_at, scope_count, rpc_calls, rows_written, ok, error)
    VALUES
      (${task.name}, ${startedAt}, ${finishedAt},
       ${result.scopeCount ?? 0}, ${result.rpcCalls ?? 0},
       ${result.rowsWritten ?? 0}, ${ok}, ${error})
  `.catch((err) => {
    console.error(`[worker.audit] failed to log ${task.name}:`, err)
  })

  await pruneIterations()
}

async function drainRefreshQueue(): Promise<void> {
  if (refreshQueue.size === 0) return
  const next = refreshQueue.values().next().value as string | undefined
  if (!next) return
  refreshQueue.delete(next)
  refreshInFlight.add(next)
  try {
    await refreshArtist(next)
  } catch (err) {
    console.error(`[worker.refresh-artist] ${next}:`, err)
  } finally {
    refreshInFlight.delete(next)
  }
}

async function drainRefreshTokenQueue(): Promise<void> {
  if (refreshTokenQueue.size === 0) return
  const next = refreshTokenQueue.values().next().value as string | undefined
  if (!next) return
  refreshTokenQueue.delete(next)
  refreshTokenInFlight.add(next)
  const sep = next.lastIndexOf(":")
  const contract = next.slice(0, sep)
  const tokenId = next.slice(sep + 1)
  try {
    await refreshToken(contract, tokenId)
  } catch (err) {
    console.error(`[worker.refresh-token] ${next}:`, err)
  } finally {
    refreshTokenInFlight.delete(next)
  }
}

export async function startScheduler(): Promise<void> {
  console.log(`[worker] starting scheduler with ${tasks.length} tasks`)

  const offsets = startOffsets(tasks.length)
  tasks.forEach((task, i) => {
    setTimeout(() => {
      void runTask(task)
      setInterval(() => void runTask(task), task.intervalMs)
    }, offsets[i])
  })

  // Refresh-artist + refresh-token queue workers — drain continuously.
  setInterval(() => void drainRefreshQueue(), 2_000)
  setInterval(() => void drainRefreshTokenQueue(), 2_000)
}
