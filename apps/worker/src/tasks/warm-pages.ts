/**
 * Ask the site for its shared list pages every minute.
 *
 * Netlify's CDN keeps each one for 60 s (see `headers` in the web app's
 * next.config.ts). Traffic is light, so without this most visitors would
 * arrive after it expired and wait for the page, often behind a server that
 * has to start first. The pages are asked for together, which also keeps a few
 * servers running for every other page.
 */
import { SITE_URL } from "@pin/shared"
import type { TaskResult } from "../scheduler.ts"

const PAGES = ["/", "/works", "/artists", "/auctions"]

export async function warmPages(): Promise<TaskResult> {
  // Local and preview workers must not call the live site.
  if (process.env.RAILWAY_ENVIRONMENT_NAME !== "production") return { scopeCount: 0 }
  const statuses = await Promise.all(PAGES.map(async (path) => {
    const res = await fetch(SITE_URL + path, {
      headers: {
        "user-agent": "pnd-worker/warm-pages",
        accept: "text/html",
        // The CDN keeps one copy per encoding. Ask for the one browsers get.
        "accept-encoding": "gzip, deflate, br",
      },
      signal: AbortSignal.timeout(30_000),
    })
    await res.arrayBuffer()
    return `${path} ${res.status}`
  }))
  const failed = statuses.filter((s) => !s.endsWith(" 200"))
  if (failed.length) throw new Error(`pages did not load: ${failed.join(", ")}`)
  return { scopeCount: PAGES.length }
}
