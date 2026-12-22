/**
 * SQL that lists every indexed work once, with its artist, platform and title.
 *
 * Two readers must agree on it: the web app's live /works query and the
 * worker task that stores the result in `works_directory` for fast search.
 * Pure strings, no imports, so both runtimes can load it.
 */
export const solitudeToken = "0x4490f1dadefa3234961404f5cc58056296eb4a89"
export const solitudeArtist = { name: "Anton Dubrovin", href: "/artist/anton-dubrovin" }

// Immutable image references from the six tokenURI records. Read their
// current WebGL documents only when someone chooses to play the pair.
export const solitudeImages = [
  "tRJIsFLnh_T2hQZsw_h2c0jx7KPAdp3KYyrPi_dj2tk",
  "gRuoxGbc7Rcn8QwH23tfVcRt4QIUjxasJJuKimS4CIY",
  "QxLU6yT7WDR5OK8sw3Xh6ZiIFjehImW3__FzifV1VV0",
  "9KkiOg4Kt_XbGW2HOkGObd_Oe-ftaeMlzd43lVspUuU",
  "v-3HeGaxpC50IA53VryKOMKU4119hbADzAaokFrUOIA",
  "d2KAIa1-zlEK4Xg1m77ekAyCvDkvBH-AQfPhuXYNISI",
]

const zeroAddress = "0x0000000000000000000000000000000000000000"

export type DirectorySources = {
  /** Ponder schema name, already validated by the caller. */
  schema: string
  /** Lowercase address of the shared FoundationNFT contract. */
  foundation: string
}

export function worksDirectorySql({ schema, foundation }: DirectorySources) {
  // A mint can occur in the worker, the live index and a historical seed.
  // Deduplicate the token before filtering. Auction sellers are never artist credits.
  const sources = `
    WITH factories(collection, creator, platform) AS (
      SELECT collection, creator, 'foundation' FROM fnd_collections_seed
      UNION ALL SELECT collection, creator, 'foundation' FROM ${schema}.fnd_collections
      UNION ALL SELECT contract, address, 'mint' FROM ${schema}.mint_creators
      UNION ALL SELECT contract, sender, 'tl' FROM ${schema}.tl_creators
    ), surface AS (
      SELECT collection, CASE WHEN collection = '${solitudeToken}' THEN 'anton-dubrovin'
        WHEN owner_confirmed IS NOT FALSE THEN CASE WHEN owner_renounced THEN launch_owner ELSE owner END
      END AS artist, owner_confirmed, created_at_block FROM ${schema}.collections
    ), sources(contract, token_id, artist, platform, block, position, priority) AS NOT MATERIALIZED (
      SELECT lower(contract), token_id, lower(artist),
             CASE platform WHEN 'fnd-collection' THEN 'foundation' WHEN 'fnd-shared' THEN 'foundation'
               WHEN 'srv2-shared' THEN 'superrare' WHEN 'sovereign' THEN 'other' ELSE platform END,
             mint_block, mint_log_index, 1
      FROM artist_tokens
      UNION ALL
      SELECT contract, token_id::text, creator, 'foundation', block_number, log_index, 2
      FROM ${schema}.fnd_artist_tokens
      UNION ALL
      SELECT contract, token_id::text, creator, 'superrare', block_number, log_index, 2
      FROM ${schema}.srv2_artist_tokens
      UNION ALL
      SELECT '${foundation}', token_id, creator, 'foundation', mint_block, mint_log_index, 3
      FROM fnd_shared_mints_seed
      UNION ALL
      SELECT t.collection, t.token_id::text, c.artist, 'surface', t.updated_at_block, t.mint_index, 0
      FROM ${schema}.collection_tokens t JOIN surface c USING (collection)
    )`

  // The ownership mirrors and the Surface tables can know about a burn
  // before metadata refresh. All three keys are non-null in their source tables.
  const live = `
      (NOT coalesce(m.burned, false) OR (contract, token_id) IN (
        SELECT collection, token_id::text FROM ${schema}.collection_tokens WHERE NOT burned
      ))
      AND (contract, token_id) NOT IN (
        SELECT contract, token_id FROM token_owners WHERE owner = '${zeroAddress}'
        UNION ALL SELECT contract, token_id::text FROM ${schema}.token_ownership WHERE owner = '${zeroAddress}'
        UNION ALL SELECT collection, token_id::text FROM ${schema}.collection_tokens WHERE burned
      )`

  const hasPreview = `(m.image_url IS NOT NULL OR m.animation_url IS NOT NULL
    OR (contract = '${solitudeToken}' AND token_id IN (${solitudeImages.map((_, i) => `'${i + 1}'`).join(", ")})))`

  const works = `
    , traded AS (
      SELECT token_contract AS contract, token_id::text, 'other' AS platform FROM ${schema}.pnd_auctions
      UNION ALL SELECT nft_contract, token_id::text, 'other' FROM ${schema}.fnd_auctions
      UNION ALL SELECT nft_contract, token_id::text, 'other' FROM ${schema}.fnd_buy_nows
      UNION ALL SELECT nft_contract, token_id::text, 'other' FROM ${schema}.fnd_sales
      UNION ALL SELECT contract, token_id::text,
        CASE WHEN source = 'foundation-shared' THEN 'foundation' ELSE 'superrare' END
        FROM ${schema}.token_ownership
    ), tokens AS (
      SELECT DISTINCT ON (contract COLLATE "C", token_id COLLATE "C") contract, token_id, artist, platform, block, position
      FROM (
        SELECT * FROM sources
        UNION ALL SELECT contract, token_id, NULL, platform, NULL, NULL, 4 FROM traded
      ) refs ORDER BY contract COLLATE "C", token_id COLLATE "C", priority, block, position, artist, platform
    ), directory AS (
      SELECT contract, token_id, nullif(coalesce(t.artist, f.creator), '${zeroAddress}') AS artist,
             coalesce(f.platform, t.platform, 'other') AS platform,
             t.block, t.position, coalesce(nullif(m.name, ''), c.name || ' #' || token_id) AS title,
             ${hasPreview} AS preview
      FROM tokens t FULL JOIN token_metadata m USING (contract, token_id)
      LEFT JOIN (SELECT DISTINCT ON (collection COLLATE "C") * FROM factories ORDER BY collection COLLATE "C", platform, creator) f
        ON f.collection = contract AND t.artist IS NULL
      LEFT JOIN ${schema}.collections c ON c.collection = t.contract
      WHERE (t.contract IS NOT NULL OR (m.contract ~ '^0x[a-f0-9]{40}$' AND m.token_id ~ '^(0|[1-9][0-9]{0,77})$'
        AND (m.name IS NOT NULL OR m.image_url IS NOT NULL OR m.animation_url IS NOT NULL)))
        AND ${live}
    )`

  return { sources, live, hasPreview, works }
}

/** Every column stored in `works_directory`, in table order. */
export function worksDirectorySnapshot(from: DirectorySources) {
  const { sources, works } = worksDirectorySql(from)
  return `${sources}${works}
    SELECT d.contract, d.token_id, d.artist, n.display_name, d.platform,
           d.block::bigint AS block, d.position::bigint AS position,
           d.title, d.preview,
           lower(concat_ws(E'\\n', d.title, n.display_name, d.artist, d.contract)) AS search
    FROM directory d
    LEFT JOIN ens_identities e ON e.address = d.artist
    CROSS JOIN LATERAL (SELECT CASE WHEN d.artist = 'anton-dubrovin'
      THEN '${solitudeArtist.name}' ELSE e.ens_name END AS display_name) n`
}
