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
): Promise<T> {
  const encoded = await pgCache(
    `${key}:wagmi-v1:${PND_CHAIN_ID}`,
    ttl,
    async () => serialize(await read()),
    // An RPC failure can also look like a missing collection or token.
    value => value !== "null" && complete(),
  )
  return deserialize<T>(encoded)
}
