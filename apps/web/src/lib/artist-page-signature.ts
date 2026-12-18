import { keccak256, stringToHex, verifyMessage, type Address } from "viem"
import { parseSelection, type Selection } from "./artist-page"

export type PageChange = {
  address: Address
  revision: number
  expires: number
  selection: Selection | null
}

export function pageMessage(change: PageChange, origin: string) {
  const { address, revision, expires, selection } = change
  return [
    "PND artist page · v1",
    origin,
    selection ? "Publish my artist page" : "Remove my artist page edits",
    "Artist " + address,
    "Current revision " + revision,
    "Expires " + new Date(expires * 1000).toISOString(),
    ...(selection
      ? [
          "Name " + JSON.stringify(selection.name),
          "Works " + selection.items.length,
          "Website " + JSON.stringify(selection.url),
          "Other link " + JSON.stringify(selection.extra),
          "Show auctions " + (selection.sales ? "yes" : "no"),
        ]
      : []),
    "Page hash " + keccak256(stringToHex(JSON.stringify(selection))),
  ].join("\n")
}

export async function verifyChange(body: unknown, address: string, origin: string, now: number) {
  if (!body || typeof body !== "object" || !/^0x[a-f0-9]{40}$/.test(address)) return null
  const { revision, expires, signature, selection } = body as Record<string, unknown>
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    typeof expires !== "number" ||
    !Number.isSafeInteger(expires) ||
    expires < now ||
    expires > now + 360 ||
    typeof signature !== "string" ||
    !/^0x[a-fA-F0-9]{130}$/.test(signature)
  )
    return null
  try {
    const change: PageChange = {
      address: address as Address,
      revision,
      expires,
      selection: selection === null ? null : parseSelection(selection),
    }
    return (await verifyMessage({
      address: change.address,
      message: pageMessage(change, origin),
      signature: signature as `0x${string}`,
    }))
      ? change
      : null
  } catch {
    return null
  }
}
