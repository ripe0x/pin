import "server-only"
import { isAddress } from "viem"
import { resolveArtistName } from "./artist-queries"

/** The address for an /artist/<address or ENS name> segment, or null when the
 *  name has none. Throws when the lookup itself fails. */
export async function resolveArtistParam(raw: string): Promise<string | null> {
  const decoded = decodeURIComponent(raw)
  if (isAddress(decoded, { strict: false })) return decoded.toLowerCase()
  return (await resolveArtistName(decoded))?.toLowerCase() ?? null
}
