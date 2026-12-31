// Loaded into the server under test by check-outages.mjs. Makes its outbound
// requests fail or hang on demand. It never invents a successful answer.
const fs = require("node:fs")
const real = globalThis.fetch
const local = /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input)
  const mode = local.test(url) || url.startsWith("data:") ? "up" : fs.readFileSync(process.env.OUTAGE_UPSTREAMS, "utf8").trim()
  if (mode === "down") throw new TypeError("fetch failed (induced)")
  if (mode === "hang") {
    const signal = init?.signal ?? input?.signal
    return new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason)))
  }
  return real(input, init)
}
