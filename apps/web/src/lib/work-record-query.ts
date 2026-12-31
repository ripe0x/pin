import { FOUNDATION_NFT, MAINNET_CHAIN_ID, SUPERRARE_V2_NFT } from "@pin/addresses"
import { zeroAddress } from "viem"
import { INDEXER_SCHEMA as schema } from "./indexer-schema"

const foundation = FOUNDATION_NFT[MAINNET_CHAIN_ID].toLowerCase()
const superrare = SUPERRARE_V2_NFT[MAINNET_CHAIN_ID].toLowerCase()

/**
 * Who made a token, from stored records only, for a row exposing `contract`,
 * `token_id` and `key` (`contract-tokenId`, the Ponder primary key).
 *
 * Token-level records come first. A collection's deployer is used only for
 * contracts that belong to a single artist. A listing's seller is never credit.
 * `token-creator:` entries are answers the chain gave earlier.
 */
export const storedCreatorSql = (ref: string) => `nullif(lower(coalesce(
    (SELECT artist FROM artist_tokens WHERE contract = ${ref}.contract AND token_id = ${ref}.token_id),
    (SELECT creator FROM ${schema}.fnd_artist_tokens WHERE id = ${ref}.key),
    (SELECT creator FROM ${schema}.srv2_artist_tokens WHERE id = ${ref}.key),
    (SELECT creator FROM fnd_shared_mints_seed WHERE ${ref}.contract = '${foundation}' AND token_id = ${ref}.token_id),
    (SELECT creator FROM fnd_collections_seed WHERE collection = ${ref}.contract),
    (SELECT creator FROM ${schema}.fnd_collections WHERE collection = ${ref}.contract),
    (SELECT address FROM ${schema}.mint_creators WHERE contract = ${ref}.contract),
    (SELECT sender FROM ${schema}.tl_creators WHERE contract = ${ref}.contract),
    (SELECT CASE WHEN owner_confirmed IS NOT FALSE THEN CASE WHEN owner_renounced THEN launch_owner ELSE owner END END
      FROM ${schema}.collections WHERE collection = ${ref}.contract),
    (SELECT value->>'v' FROM cache_entries
      WHERE cache_entries.key = 'token-creator:' || ${ref}.contract || ':' || ${ref}.token_id AND expires_at > now())
  )), '${zeroAddress}')`

/**
 * Everything the page needs before it can show a work: $1 contract (lowercase),
 * $2 token id. One indexed statement, always one row. Nothing here is live
 * market or ownership state.
 */
export const workRecordSql = `
  WITH ref AS (SELECT $1::text AS contract, $2::text AS token_id, $1::text || '-' || $2::text AS key),
  work AS MATERIALIZED (
    SELECT ref.*, ${storedCreatorSql("ref")} AS creator FROM ref
  )
  SELECT w.creator, e.address IS NOT NULL AS named, e.ens_name, e.avatar_url,
    m.contract IS NOT NULL AS stored,
    m.name, m.description, m.image_url, m.animation_url, m.raw_uri,
    -- The ownership mirrors and Surface tables can know about a burn first.
    (coalesce(m.burned, false) AND c.burned IS DISTINCT FROM false)
      OR coalesce(c.burned, false)
      OR coalesce(o.owner = '${zeroAddress}', false)
      OR coalesce(p.owner = '${zeroAddress}', false) AS gone,
    o.contract IS NOT NULL OR p.id IS NOT NULL OR c.id IS NOT NULL OR w.creator IS NOT NULL
      OR s.contract IS NOT NULL AS known,
    s.contract IS NOT NULL AS erc1155,
    edition.contract IS NOT NULL AS is_mint, edition.mint_time::text AS mint_time,
    d.thumbnail_url, d.poster_url,
    CASE WHEN muri.id IS NOT NULL THEN jsonb_build_object(
      'artistUriCount', muri.artist_uri_count, 'collectorUriCount', muri.collector_uri_count,
      'selectedIndex', muri.selected_index, 'fileHash', muri.file_hash,
      'mimeType', muri.mime_type, 'displayMode', muri.display_mode) END AS muri
  FROM work w
  LEFT JOIN token_metadata m USING (contract, token_id)
  LEFT JOIN token_owners o USING (contract, token_id)
  LEFT JOIN token_1155_stats s USING (contract, token_id)
  LEFT JOIN artist_tokens edition ON edition.contract = w.contract AND edition.token_id = w.token_id
    AND edition.platform = 'mint'
  LEFT JOIN token_media_delivery d ON d.contract = w.contract AND d.token_id = w.token_id AND d.status = 'ready'
    AND d.source_url = coalesce(nullif(m.image_url, ''), nullif(m.animation_url, ''))
  LEFT JOIN ${schema}.token_ownership p ON p.id = w.key
  LEFT JOIN ${schema}.collection_tokens c ON c.id = w.key
  LEFT JOIN ${schema}.muri_tokens muri ON muri.id = w.key
  LEFT JOIN ens_identities e ON e.address = w.creator`

/**
 * A work's owner, edition size and recorded history, read live. Same
 * parameters. Every address carries its stored name, so nobody waits on ENS.
 */
export const workHistorySql = `
  WITH moves AS (
    SELECT from_addr AS from, to_addr AS to, NULL::text AS amount, block_time::text AS time, tx_hash AS tx,
           block_number, log_index
    FROM token_transfers WHERE contract = $1 AND token_id = $2
    ORDER BY block_number DESC, log_index DESC LIMIT 50
  ), mints AS (
    SELECT '${zeroAddress}' AS from, to_addr AS to, amount::text, coalesce(block_time, 0)::text AS time, tx_hash AS tx,
           block_number, log_index
    FROM token_1155_mints WHERE contract = $1 AND token_id = $2
    ORDER BY block_number DESC, log_index DESC LIMIT 50
  ), sales AS (
    SELECT 'sovereign' AS source, house AS market, auction_id::text AS auction, seller AS from, winner AS to,
           (coalesce(seller_proceeds, 0) + coalesce(protocol_fee, 0))::text AS amount,
           settled_at_time::text AS time, lifecycle_tx_hash AS tx
    FROM ${schema}.pnd_auctions
    WHERE token_contract = $1 AND token_id = $2::text::numeric AND status = 'settled' AND winner IS NOT NULL
    UNION ALL
    SELECT 'foundation', $3::text, auction_id::text, seller, highest_bidder,
           (coalesce(finalized_total_fees, 0) + coalesce(finalized_creator_rev, 0) + coalesce(finalized_seller_rev, 0))::text,
           finalized_at_time::text, finalized_tx_hash
    FROM ${schema}.fnd_auctions
    WHERE nft_contract = $1 AND token_id = $2::text::numeric AND status = 'finalized' AND highest_bidder IS NOT NULL
  ), stats AS (
    SELECT total_supply::text AS supply, owner_count FROM token_1155_stats WHERE contract = $1 AND token_id = $2
  ), owner AS (
    SELECT coalesce(
      (SELECT owner FROM ${schema}.token_ownership WHERE id = $1::text || '-' || $2::text),
      -- The worker follows transfers per artist contract. On the shared
      -- contracts it notes an owner once, at discovery, which goes stale.
      (SELECT owner FROM token_owners WHERE contract = $1 AND token_id = $2
        AND contract NOT IN ('${foundation}', '${superrare}'))) AS address
  ), people AS (
    SELECT address FROM owner UNION SELECT "from" FROM moves UNION SELECT "to" FROM moves
    UNION SELECT "to" FROM mints UNION SELECT "from" FROM sales UNION SELECT "to" FROM sales
  )
  SELECT (SELECT address FROM owner) AS owner,
    (SELECT supply FROM stats) AS supply, (SELECT owner_count FROM stats) AS owner_count,
    coalesce((SELECT jsonb_agg(to_jsonb(m) - 'block_number' - 'log_index' ORDER BY block_number DESC, log_index DESC) FROM moves m), '[]') AS moves,
    coalesce((SELECT jsonb_agg(to_jsonb(m) - 'block_number' - 'log_index' ORDER BY block_number DESC, log_index DESC) FROM mints m), '[]') AS mints,
    coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.time::bigint DESC) FROM sales s), '[]') AS sales,
    coalesce((SELECT jsonb_object_agg(e.address, e.ens_name) FROM people JOIN ens_identities e USING (address)
      WHERE e.ens_name IS NOT NULL), '{}') AS names`
