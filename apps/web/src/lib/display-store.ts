import "server-only"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { finishDatabaseWork } from "./db"
import { createDisplay, type DisplayBackend } from "./display-copies"

export type { Shown } from "./display-copies"

/** See display-copies.ts for the rules, and for what may be stored. */
export const { display, expireDisplay } = createDisplay({
  backend,
  background: (work) => void finishDatabaseWork(work),
})

let chosen: Promise<DisplayBackend> | undefined
function backend(): Promise<DisplayBackend> {
  return (chosen ??= chooseBackend().catch((error) => {
    chosen = undefined
    throw error
  }))
}

async function chooseBackend(): Promise<DisplayBackend> {
  if (process.env.NETLIFY_BLOBS_CONTEXT || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    const { getDeployStore, getStore } = await import("@netlify/blobs")
    // Production shares one store across deploys. A preview reads the same
    // database with different code, so its copies stay in its own deploy.
    const production = (process.env.PND_DB_CLIENT ?? "").startsWith("pnd-web/production/")
    const store = production ? getStore("pnd-display") : getDeployStore("pnd-display")
    return {
      get: (key) => store.get(key),
      set: async (key, body) => { await store.set(key, body) },
    }
  }
  const dir = process.env.DISPLAY_STORE_DIR || join(process.cwd(), ".next", "cache", "pnd-display")
  await mkdir(dir, { recursive: true })
  return {
    get: (key) => readFile(join(dir, key), "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null
      throw error
    }),
    set: async (key, body) => {
      const temporary = join(dir, `${key}.${process.pid}.${Math.random().toString(36).slice(2)}`)
      await writeFile(temporary, body)
      await rename(temporary, join(dir, key))
    },
  }
}
