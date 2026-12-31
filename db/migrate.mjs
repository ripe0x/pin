// Apply every .sql file in db/migrations/ once, tracked in a `_migrations`
// table so re-runs are no-ops. Each file runs in its own transaction.
//
// The worker calls migrate() when it starts. To run it by hand:
//   pnpm db:migrate                           (DATABASE_URL from the root .env)
//   DATABASE_URL=... node db/migrate.mjs

import { readdir, readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const MIGRATIONS_DIR = join(HERE, "migrations")
// Any fixed number: it only has to be the same for everyone who migrates.
const LOCK = 7_163_033

// ALTER TABLE waits for every open read of the table, and new reads wait behind
// it. A paused serverless function can hold a read open for minutes, so waiting
// would take the site down with it. Give up quickly and try again instead. The
// total stays under Railway's five minute health check, which keeps the previous
// worker running if this never gets through.
const LOCK_WAIT = "1s"
const LOCK_RETRIES = 20
const LOCK_PAUSE_MS = 10_000

/**
 * `postgres` is the driver, passed in so that callers use their own copy.
 * Throws if a migration fails; the ones before it stay applied.
 */
export async function migrate(postgres, url, { dir = MIGRATIONS_DIR, log = console.log, pauseMs = LOCK_PAUSE_MS } = {}) {
  // One connection, so the lock below covers every statement.
  const sql = postgres(url, {
    ssl: "prefer",
    prepare: false,
    max: 1,
    idle_timeout: 0,
    max_lifetime: null,
    connect_timeout: 10,
    onnotice: () => {},
  })

  try {
    // Two deploys, or a deploy and a person, may start at the same time.
    // Ending the connection releases the lock.
    await sql`SELECT pg_advisory_lock(${LOCK})`
    await sql`
      CREATE TABLE IF NOT EXISTS _migrations (
        filename    TEXT PRIMARY KEY,
        applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `
    const done = new Set((await sql`SELECT filename FROM _migrations`).map((r) => r.filename))
    const pending = (await readdir(dir)).filter((f) => f.endsWith(".sql") && !done.has(f)).sort()

    for (const filename of pending) {
      const body = await readFile(join(dir, filename), "utf8")
      const apply = () => sql.begin(async (tx) => {
        await tx.unsafe(`SET LOCAL lock_timeout = '${LOCK_WAIT}'`)
        await tx.unsafe(body)
        await tx`INSERT INTO _migrations (filename) VALUES (${filename})`
      })
      for (let tries = 1; ; tries++) {
        try {
          await apply()
          break
        } catch (cause) {
          if (cause.code !== "55P03" || tries > LOCK_RETRIES) {
            throw new Error(`Migration ${filename} failed: ${cause.message}`, { cause })
          }
          log(`  wait   ${filename}: a table is in use, trying again`)
          await new Promise((resolve) => setTimeout(resolve, pauseMs))
        }
      }
      log(`  apply  ${filename}`)
    }
    log(pending.length ? `Applied ${pending.length} migration(s).` : "Migrations up to date.")
    return pending
  } finally {
    await sql.end()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = process.env.DATABASE_URL
  if (!url) {
    console.error("DATABASE_URL is not set. Aborting.")
    process.exit(1)
  }
  await migrate((await import("postgres")).default, url)
}
