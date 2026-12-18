import "server-only"
import { sql } from "./db"
import { INDEXER_SCHEMA } from "./indexer-schema"
import type { MediaRecord } from "@pnd/media"

/** Kept as an alias so existing call sites don't have to rename their type import. */
export type MediaDelivery = MediaRecord

// Only the bounded artist share renderer and the visible-tile API enqueue
// work. The client supplies token IDs, never source URLs or storage keys.
export async function requestMissing(
  refs: readonly { contract: string; tokenId: string }[],
): Promise<boolean> {
  if (!sql || !refs.length) return false
  try {
    await sql`
      INSERT INTO token_media_requests (contract, token_id)
      SELECT w.contract, w.token_id FROM unnest(
        ${refs.map((ref) => ref.contract.toLowerCase())}::text[],
        ${refs.map((ref) => ref.tokenId)}::text[]
      ) AS w(contract, token_id)
      JOIN token_metadata m USING (contract, token_id)
      LEFT JOIN token_media_delivery d USING (contract, token_id)
      WHERE d.contract IS NULL AND NOT m.burned
        AND COALESCE(NULLIF(m.image_url, ''), NULLIF(m.animation_url, '')) IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM ${sql(INDEXER_SCHEMA)}.collections c WHERE lower(c.collection) = w.contract)
      ON CONFLICT DO NOTHING
    `
    return true
  } catch (error) {
    console.warn("[media-delivery] could not queue thumbnail requests:", error)
    return false
  }
}

// A null entry means eligible for first delivery when visible. No entry
// means already queued, excluded, or unavailable. Never enqueue on reads.
export type DeliveryMap = Map<string, MediaDelivery | null>

export async function getMediaDeliveries(
  refs: readonly { contract: string; tokenId: string }[],
): Promise<DeliveryMap> {
  if (!sql || refs.length === 0) return new Map()
  try {
    const rows = (await sql`
      WITH wanted(contract, token_id) AS (
        SELECT * FROM unnest(
          ${refs.map((ref) => ref.contract.toLowerCase())}::text[],
          ${refs.map((ref) => ref.tokenId)}::text[]
        )
      )
      SELECT w.contract, w.token_id, d.status, d.media_kind, d.source_url,
             d.resolved_url, d.thumbnail_url, d.poster_url, d.width, d.height,
             d.duration_ms, d.mime_type, d.source_bytes, d.derivative_bytes,
             d.source_sha256, d.derivative_sha256, d.preferred_gateway,
             d.attempt_count, d.last_error, d.last_attempt_at,
             d.last_success_at, d.next_attempt_at
        FROM wanted w
        LEFT JOIN token_media_delivery d USING (contract, token_id)
        LEFT JOIN token_media_requests r USING (contract, token_id)
        LEFT JOIN token_metadata m USING (contract, token_id)
        WHERE d.contract IS NOT NULL OR (
          r.contract IS NULL AND NOT m.burned
          AND COALESCE(NULLIF(m.image_url, ''), NULLIF(m.animation_url, '')) IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM ${sql(INDEXER_SCHEMA)}.collections c WHERE lower(c.collection) = w.contract)
        )
    `) as Array<{
      contract: string
      token_id: string
      status: MediaDelivery["status"] | null
      media_kind: MediaDelivery["kind"]
      source_url: string
      resolved_url: string | null
      thumbnail_url: string | null
      poster_url: string | null
      width: number | null
      height: number | null
      duration_ms: number | null
      mime_type: string | null
      source_bytes: number | null
      derivative_bytes: number | null
      source_sha256: string | null
      derivative_sha256: string | null
      preferred_gateway: string | null
      attempt_count: number
      last_error: string | null
      last_attempt_at: Date | null
      last_success_at: Date | null
      next_attempt_at: Date | null
    }>
    return new Map(
      rows.map((row) => [
        `${row.contract.toLowerCase()}:${row.token_id}`,
        row.status === null ? null : {
          contract: row.contract.toLowerCase(),
          tokenId: row.token_id,
          sourceUrl: row.source_url,
          resolvedUrl: row.resolved_url,
          kind: row.media_kind,
          status: row.status,
          thumbnailUrl: row.thumbnail_url,
          posterUrl: row.poster_url,
          width: row.width,
          height: row.height,
          durationMs: row.duration_ms,
          mimeType: row.mime_type,
          sourceBytes: row.source_bytes,
          derivativeBytes: row.derivative_bytes,
          sourceSha256: row.source_sha256,
          derivativeSha256: row.derivative_sha256,
          preferredGateway: row.preferred_gateway,
          attemptCount: row.attempt_count,
          lastError: row.last_error,
          lastAttemptAt: row.last_attempt_at?.toISOString() ?? null,
          lastSuccessAt: row.last_success_at?.toISOString() ?? null,
          nextAttemptAt: row.next_attempt_at?.toISOString() ?? null,
        },
      ]),
    )
  } catch (error) {
    // Additive migration rollout: old web instances must keep serving while
    // migration 027 is applied. Any other failure is logged, never disguised
    // as a ready derivative.
    console.warn("[media-delivery] delivery rows unavailable:", error)
    return new Map()
  }
}
