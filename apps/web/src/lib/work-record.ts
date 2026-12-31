import "server-only"
import { cache } from "react"
import { FOUNDATION_NFT, MAINNET_CHAIN_ID, NFT_MARKET } from "@pin/addresses"
import { ipfsToHttp } from "@pin/shared"
import { finishDatabaseWork, sql, within } from "./db"
import { display } from "./display-store"
import type { MuriTokenOverlay } from "./reads"
import { resolveTokenMetadataDirect, tokenExistsOnChain } from "./onchain-discovery"
import { workMedia } from "./work-media"
import { workHistorySql, workRecordSql } from "./work-record-query"

/**
 * What identifies a work: artwork, title and artist. These stay true, so the
 * page can show an older copy while the database is unavailable. Owners,
 * auctions and history are read live and never come from here.
 */
export type WorkRecord = {
  title: string | null
  description: string
  /** Null when no image or animation is known yet. */
  media: ReturnType<typeof workMedia> | null
  /** Small stored copy, shown until the original loads or if it never does. */
  previewUrl: string | null
  metadataSourceUrl: string | null
  creator: { address: string; name: string | null; avatarUrl: string | null; looked: boolean } | null
  isErc1155: boolean
  isMint: boolean
  mintTime: number | null
  muri: MuriTokenOverlay | null
  gone: boolean
  /** An index has seen this token, even if its metadata is missing. */
  known: boolean
}

type RecordRow = {
  creator: string | null
  named: boolean
  ens_name: string | null
  avatar_url: string | null
  name: string | null
  description: string | null
  image_url: string | null
  animation_url: string | null
  raw_uri: string | null
  gone: boolean
  known: boolean
  erc1155: boolean
  is_mint: boolean
  mint_time: string | null
  thumbnail_url: string | null
  poster_url: string | null
  muri: MuriTokenOverlay | null
}

const TOKEN_ID = /^(0|[1-9]\d{0,77})$/
const ADDRESS = /^0x[0-9a-f]{40}$/
/** How long a first visit waits for a token nothing is stored for. */
const LOOKUP_WAIT_MS = 6_000

/** Route params to a token, or null when they cannot name one. */
export function parseWork(handle: string, tokenId: string) {
  if (!TOKEN_ID.test(tokenId)) return null
  const lower = handle.toLowerCase()
  return { contract: ADDRESS.test(lower) ? lower : FOUNDATION_NFT[MAINNET_CHAIN_ID].toLowerCase(), tokenId }
}

export const workKey = (contract: string, tokenId: string) => `work:${contract.toLowerCase()}:${tokenId}`

async function readRecord(contract: string, tokenId: string): Promise<WorkRecord> {
  if (!sql) throw new Error("No database")
  const [row] = await sql.unsafe<RecordRow[]>(workRecordSql, [contract, tokenId], { prepare: true })
  const hasMedia = !!(row.image_url || row.animation_url)
  return {
    title: row.name,
    description: row.description ?? "",
    media: hasMedia ? workMedia(contract, tokenId, { image: row.image_url, animation_url: row.animation_url }) : null,
    previewUrl: row.thumbnail_url ?? row.poster_url,
    // `data:` URIs are inline JSON with nothing external to open.
    metadataSourceUrl: row.raw_uri && !row.raw_uri.startsWith("data:") ? ipfsToHttp(row.raw_uri) : null,
    creator: row.creator
      ? { address: row.creator, name: row.ens_name, avatarUrl: row.avatar_url, looked: row.named }
      : null,
    isErc1155: row.erc1155,
    isMint: row.is_mint,
    mintTime: row.mint_time === null ? null : Number(row.mint_time),
    muri: row.muri,
    gone: row.gone,
    known: row.known,
  }
}

const isBlank = (work: WorkRecord) => !work.title && !work.description && !work.media

/**
 * The record for one work, or null when the token does not exist. Throws when
 * the database is unavailable and no earlier copy exists.
 *
 * Shared by the page and its metadata within a request.
 */
export const getWork = cache(async (contract: string, tokenId: string): Promise<WorkRecord | null> => {
  const load = () => readRecord(contract, tokenId)
  let { value: work } = await display(workKey(contract, tokenId), load, {
    freshMs: 60_000,
    staleMs: 24 * 60 * 60_000,
    waitMs: 2_000,
    // A blank record is a gap to fill, not a good copy.
    keep: (record) => record.gone || !isBlank(record),
  })
  if (work.gone) return null
  if (!isBlank(work)) return work

  // Nothing is stored, so there is nothing to show without this lookup.
  const found = await within(resolveTokenMetadataDirect(contract, tokenId), LOOKUP_WAIT_MS).catch(() => null)
  if (found) work = await load()
  if (work.gone) return null
  if (isBlank(work) && !work.known &&
      await within(tokenExistsOnChain(contract, tokenId), 2_000).catch(() => null) === false) return null
  return work
})

export type WorkMove = { from: string; to: string; amount: string | null; time: string; tx: string }
export type WorkSale = {
  source: "sovereign" | "foundation"
  market: string
  auction: string
  from: string
  to: string
  amount: string
  time: string
  tx: string | null
}
export type WorkHistory = {
  /** From the ownership indexes. Null when they do not follow this token. */
  owner: string | null
  supply: string | null
  owner_count: number | null
  moves: WorkMove[]
  mints: WorkMove[]
  sales: WorkSale[]
  names: Record<string, string>
}

/** Current owner, edition and recorded history. Always read live. */
export const getWorkHistory = cache(async (contract: string, tokenId: string): Promise<WorkHistory> => {
  if (!sql) throw new Error("No database")
  const [row] = await finishDatabaseWork(sql.unsafe<WorkHistory[]>(
    workHistorySql, [contract, tokenId, NFT_MARKET[MAINNET_CHAIN_ID].toLowerCase()], { prepare: true },
  ))
  return row
})
