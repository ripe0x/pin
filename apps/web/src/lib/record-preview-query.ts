import { zeroAddress } from "viem"
import { INDEXER_SCHEMA as schema } from "./indexer-schema"
import { storedCreatorSql } from "./work-record-query"

// Match the directory's live records without loading the directory. The Ponder
// mirrors share a contract-token primary key. A trade proves existence only, and
// so does a contract's deployer: `creator` decides whether the token is real,
// `artist` is who to credit.
export const storedArtworkSql = `
  WITH artwork AS (
    SELECT m.contract IS NOT NULL OR o.contract IS NOT NULL OR p.id IS NOT NULL OR c.id IS NOT NULL AS known,
      left(m.name, 256) AS name, left(m.description, 1024) AS description,
      CASE WHEN m.image_url LIKE 'data:%' THEN 'inline'
           WHEN length(m.image_url) <= 2048 THEN m.image_url END AS image,
      coalesce(
        (SELECT artist FROM artist_tokens WHERE contract = $1 AND token_id = $2 LIMIT 1),
        (SELECT creator FROM ${schema}.fnd_artist_tokens WHERE id = ref.key),
        (SELECT creator FROM ${schema}.srv2_artist_tokens WHERE id = ref.key),
        (SELECT creator FROM fnd_shared_mints_seed WHERE $1 = '0x3b3ee1931dc30c1957379fac9aba94d1c48a5405' AND token_id = $2)
      ) AS creator
    FROM (VALUES ($1::text, $2::text, $1::text || '-' || $2::text)) ref(contract, token_id, key)
    LEFT JOIN token_metadata m USING (contract, token_id)
    LEFT JOIN token_owners o USING (contract, token_id)
    LEFT JOIN ${schema}.token_ownership p ON p.id = ref.key
    LEFT JOIN ${schema}.collection_tokens c ON c.id = ref.key
    WHERE (NOT coalesce(m.burned, false) OR c.burned IS FALSE)
      AND c.burned IS NOT TRUE AND o.owner IS DISTINCT FROM '${zeroAddress}'
      AND p.owner IS DISTINCT FROM '${zeroAddress}'
  )
  SELECT artwork.*, credit.artist, e.ens_name FROM artwork
  CROSS JOIN LATERAL (
    SELECT ${storedCreatorSql("ref")} AS artist
    FROM (VALUES ($1::text, $2::text, $1::text || '-' || $2::text)) ref(contract, token_id, key)
  ) credit
  LEFT JOIN ens_identities e ON e.address = credit.artist
  WHERE known OR creator IS NOT NULL
    OR EXISTS (SELECT 1 FROM ${schema}.pnd_auctions WHERE token_contract = $1 AND token_id = $2::text::numeric)
    OR EXISTS (SELECT 1 FROM ${schema}.fnd_auctions WHERE nft_contract = $1 AND token_id = $2::text::numeric)
    OR EXISTS (SELECT 1 FROM ${schema}.fnd_buy_nows WHERE id = $1::text || '-' || $2::text)
    OR EXISTS (SELECT 1 FROM ${schema}.fnd_sales WHERE nft_contract = $1 AND token_id = $2::text::numeric)
`
