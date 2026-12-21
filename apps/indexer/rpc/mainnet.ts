import { setTimeout as sleep } from "node:timers/promises"
import {
  http, HttpRequestError, TimeoutError,
  type EIP1193Parameters, type EIP1193RequestOptions, type EIP1193RequestFn, type Transport,
} from "viem"

export const tenderly = "https://mainnet.gateway.tenderly.co"
export const backup = "https://eth.drpc.org"

function retryAfter(value: string | null) {
  if (!value) return 0
  const time = /^\d+$/.test(value) ? Date.now() + Number(value) * 1000 : Date.parse(value)
  return Number.isFinite(new Date(time).getTime()) ? time : 0
}

// Tenderly also returns HTTP 200 with a JSON-RPC rate limit error. A
// contract revert, invalid filter or range error must still reach Ponder.
function transient(error: unknown) {
  for (let e = error; e instanceof Error; e = e.cause) {
    if (e instanceof TimeoutError) return true
    if (e instanceof HttpRequestError &&
        (!e.status || e.status === 408 || e.status === 429 || e.status >= 500)) return true
    if ("code" in e && e.code === 429) return true
    if ("details" in e && typeof e.details === "string" &&
        /rate[ -]?limit|too many requests|requests per second/i.test(e.details)) return true
  }
  return false
}

// Public dRPC accepts at most 100 blocks per eth_getLogs call. Keep
// Tenderly’s 1,000-block backfill window and split only bounded ranges
// on the backup. Block-hash filters for real-time indexing pass through.
function backupChunks(args: EIP1193Parameters) {
  if (args.method !== "eth_getLogs" || !Array.isArray(args.params)) return
  const [filter] = args.params
  if (!/^0x[0-9a-f]+$/i.test(filter?.fromBlock) || !/^0x[0-9a-f]+$/i.test(filter?.toBlock)) return
  const start = BigInt(filter.fromBlock)
  const end = BigInt(filter.toBlock)
  if (end - start < 100n) return
  if (end - start >= 1_000n) throw new Error("Unexpected Ponder log range over 1,000 blocks")
  const chunks: EIP1193Parameters[] = []
  for (let from = start; from <= end; from += 100n) {
    const to = from + 99n < end ? from + 99n : end
    chunks.push({ method: args.method, params: [{
      ...filter, fromBlock: "0x" + from.toString(16), toBlock: "0x" + to.toString(16),
    }] })
  }
  return chunks
}

// One pool per indexer, shared by startup diagnostics, backfill and live
// polling. Keep this outside src/ (Ponder hashes every handler file).
export function publicMainnetRpc(urls = [tenderly, backup]): Transport {
  const providers = urls.map(url => ({
    url, failures: 0, until: 0, probe: undefined as Promise<unknown> | undefined, verified: false,
  }))
  let nextStart = 0
  return options => {
    const clients = providers.map(provider => http(provider.url, {
      retryCount: 0, // Ponder owns retries. An inner retry would bypass the cooldown.
      onFetchResponse(response) {
        // viem can discard HTTP status/headers when the body is JSON-RPC.
        if (response.status === 408 || response.status === 429 || response.status >= 500) {
          void response.body?.cancel().catch(() => {})
          throw new HttpRequestError({
            url: provider.url, status: response.status, headers: response.headers,
          })
        }
      },
    })(options))

    async function attempt(args: EIP1193Parameters, config?: EIP1193RequestOptions): Promise<unknown> {
      let lastError: unknown
      for (const [i, provider] of providers.entries()) {
        // Re-evaluate after waiting. An earlier request may have tripped
        // the cooldown. Only one request probes a recovering endpoint.
        while (provider.until <= Date.now()) {
          if (provider.probe) {
            await provider.probe.catch(() => {})
            continue
          }
          const wait = nextStart - Date.now()
          if (wait > 0) {
            await sleep(wait, undefined, { signal: config?.signal })
            continue
          }
          config?.signal?.throwIfAborted()
          if (provider.url === backup) {
            const chunks = backupChunks(args)
            if (chunks) {
              // Each chunk shares pacing and cooldown. Never return a
              // partial window if one of the reads fails.
              const logs: unknown[] = []
              for (const chunk of chunks) {
                const part = await request(chunk, config)
                if (!Array.isArray(part)) throw new Error("Invalid log response")
                logs.push(...part)
              }
              return logs
            }
          }
          nextStart = Date.now() + 200
          const probe = !provider.verified || provider.failures > 0
          // Ponder checks the combined transport. Check each endpoint
          // before accepting its first block, including after a cooldown.
          const checkChain = !provider.verified && args.method !== "eth_chainId"
          const call = clients[i].request(checkChain ? { method: "eth_chainId" } : args, config)
          if (probe) provider.probe = call
          try {
            const result = await call
            if ((checkChain || args.method === "eth_chainId") && result !== "0x1")
              throw new WrongChainError("Expected Ethereum mainnet")
            if (checkChain) {
              provider.verified = true
              continue
            }
            if (probe) {
              provider.verified = true
              provider.failures = 0
            }
            return result
          } catch (error) {
            if (config?.signal?.aborted || !(error instanceof WrongChainError || transient(error))) throw error
            lastError = error
            // Multiple in-flight errors count as one failed interval.
            if (provider.until <= Date.now()) {
              const delay = Math.min(300_000, 30_000 * 2 ** provider.failures)
              provider.failures++
              provider.verified = false
              provider.until = Date.now() + delay
              console.warn("[indexer] RPC cooldown", new URL(provider.url).hostname,
                checkChain ? "eth_chainId" : args.method, delay, "ms")
            }
            if (error instanceof HttpRequestError)
              provider.until = Math.max(provider.until, retryAfter(error.headers?.get("retry-after") ?? null))
            break
          } finally {
            if (probe) provider.probe = undefined
          }
        }
      }
      throw lastError ?? new Error("All mainnet RPC providers are cooling down")
    }

    async function request(args: EIP1193Parameters, config?: EIP1193RequestOptions) {
      try {
        return await attempt(args, config)
      } catch (error) {
        // If both endpoints are down, Ponder can exhaust its own retries
        // before either is eligible. Allow one bounded wait for a probe.
        const wait = Math.min(...providers.map(p => p.until)) - Date.now()
        if (wait <= 0 || config?.signal?.aborted) throw error
        await sleep(Math.min(wait, 300_000), undefined, { signal: config?.signal })
        return attempt(args, config)
      }
    }
    return { ...clients[0], request: request as EIP1193RequestFn }
  }
}

class WrongChainError extends Error {}
