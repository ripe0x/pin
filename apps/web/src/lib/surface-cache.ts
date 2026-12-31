import "server-only"
import { deserialize, serialize } from "@wagmi/core"
import { PND_CHAIN_ID } from "./collection"
import { pgCache } from "./pg-cache"

// Surface results contain bigint IDs, caps and amounts, including nested
// values. Keep the codec local to these typed reads. Older deployments share
// this database and expect plain values under their original cache keys.
export async function cachedSurfaceRead<T>(
  key: string,
  ttl: number,
  read: () => Promise<T>,
  complete: () => boolean = () => true,
  /** Allow an expired copy when the chain cannot be read, without what may have changed. */
  outdated?: (value: T) => T,
): Promise<T> {
  const encoded = await pgCache(
    `${key}:wagmi-v1:${PND_CHAIN_ID}`,
    ttl,
    async () => serialize(await read()),
    {
      // A missing collection or token may only be missing so far.
      shouldCache: value => value !== "null" && complete(),
      staleOnError: outdated && (value => serialize(outdated(deserialize<T>(value)))),
    },
  )
  return deserialize<T>(encoded)
}
