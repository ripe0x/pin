/**
 * Look up one token's metadata now, whatever is stored for it.
 *
 * Triggered by the token page's "Refresh metadata" button (web to worker via
 * `POST /jobs/refresh-token/:contract/:tokenId`). A failed refresh leaves the
 * stored artwork alone, like every other write (see
 * `@pin/token-metadata/store`), and only moves `fetched_at`, which the web
 * uses to limit how often the button works.
 */
import { sql } from "../db.ts"
import { client } from "../rpc.ts"
import { resolveTokenMetadataWithState } from "@pin/token-metadata"
import { metadataOutcome, recordMetadata, type MetadataOutcome } from "@pin/token-metadata/store"

export async function refreshToken(
  contract: string,
  tokenId: string,
): Promise<"resolved" | "empty"> {
  const c = contract.toLowerCase()
  const startedAt = new Date()
  const outcome = await resolveTokenMetadataWithState(client, c, tokenId)
    .then(metadataOutcome)
    .catch((err: Error): MetadataOutcome => {
      console.error(`[refresh-token] ${c}/${tokenId}:`, err)
      return { kind: "nothing", reason: err.message.slice(0, 300) }
    })
  await recordMetadata(sql, { contract: c, tokenId }, outcome, { startedAt })
  console.log(`[refresh-token] ${c}/${tokenId}: ${outcome.kind}`)
  return outcome.kind === "content" ? "resolved" : "empty"
}
