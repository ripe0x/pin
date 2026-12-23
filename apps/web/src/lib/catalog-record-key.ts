import type { Catalog } from "./catalog"

/** Changes whenever a declared contract, token or range is added or removed. */
export function catalogRecordKey(record: Pick<Catalog, "contracts" | "tokens" | "tokenRanges">): string {
  return [record.contracts.length, record.tokens.length, record.tokenRanges.length].join(":")
}
