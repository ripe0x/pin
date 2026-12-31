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

const displayName = (alias: string) => `CASE WHEN ${alias}.artist = 'anton-dubrovin'
      THEN '${solitudeArtist.name}' ELSE e.ens_name END`

/** Newest works first, then a stable tiebreak. Shared by every work listing. */
export const workTies = 'contract COLLATE "C", length(token_id), token_id COLLATE "C"'
export const newestWorks = "block DESC NULLS LAST, position DESC, " + workTies

/** Every column of `works_directory` except its ranks, in table order. */
export function worksDirectorySnapshot(from: DirectorySources) {
  const { sources, works } = worksDirectorySql(from)
  return `${sources}${works}
    SELECT d.contract, d.token_id, d.artist, n.display_name, d.platform,
           d.block::bigint AS block, d.position::bigint AS position,
           d.title, d.preview,
           lower(concat_ws(E'\\n', d.title, n.display_name, d.artist, d.contract)) AS search
    FROM directory d
    LEFT JOIN ens_identities e ON e.address = d.artist
    CROSS JOIN LATERAL (SELECT ${displayName("d")} AS display_name) n`
}

/** Who a work is grouped under. Without an artist, its contract. Never the seller. */
const maker = (alias: string) => `coalesce(${alias}.artist, ${alias}.contract)`

/**
 * Set the ranks behind "Recent by artist". `changed` names a table of works
 * whose makers need ranking again; without it, everyone is ranked.
 */
export function rankWorksSql(changed?: string) {
  const order = `preview DESC, ${newestWorks}`
  return `
    UPDATE works_directory w SET artist_turn = r.artist_turn, platform_turn = r.platform_turn
    FROM (
      SELECT contract, token_id,
             row_number() OVER (PARTITION BY maker ORDER BY ${order})::int AS artist_turn,
             row_number() OVER (PARTITION BY maker, platform ORDER BY ${order})::int AS platform_turn
      FROM (SELECT contract, token_id, platform, preview, block, position,
                   ${maker("d")} COLLATE "C" AS maker FROM works_directory d) d
      ${changed ? `WHERE maker IN (SELECT old_maker FROM ${changed} UNION SELECT new_maker FROM ${changed})` : ""}
    ) r
    WHERE (r.contract, r.token_id) = (w.contract, w.token_id)
      AND (w.artist_turn, w.platform_turn) IS DISTINCT FROM (r.artist_turn, r.platform_turn)`
}

/**
 * SQL for the /artists directory. `filter` is a SQL expression for the platform
 * filter of a candidate row aliased `s`.
 *
 * Only artist-side PND actions qualify. The worker's known_artists view also
 * includes manual seeds and deployments on unrelated platforms. House owners
 * create listings, even when selling an approved owner's work. Anyone can name
 * a Surface owner, so require indexed owner confirmation. A collection
 * deployment alone and a listing of another artist's work give no credit, so
 * each artist needs a live work, which also becomes the cover.
 */
export function artistsDirectorySql(from: DirectorySources, filters: string) {
  const { schema } = from
  const { live, hasPreview } = worksDirectorySql(from)
  return `
    , activity(artist, block) AS (
      SELECT h.owner, greatest(h.created_at_block, a.created_at_block)
      FROM ${schema}.pnd_houses h LEFT JOIN ${schema}.pnd_auctions a USING (house)
      UNION ALL SELECT artist, block_number FROM ${schema}.catalog_contracts
      UNION ALL SELECT artist, block_number FROM ${schema}.catalog_tokens
      UNION ALL SELECT artist, block_number FROM ${schema}.catalog_ranges
      UNION ALL SELECT artist, created_at_block FROM surface WHERE owner_confirmed IS TRUE
    ), participants AS (
      SELECT artist, max(block) AS last_action FROM activity
      WHERE artist IS NOT NULL AND artist <> '${zeroAddress}'
      GROUP BY artist
    )
    ${artistCandidatesSql}, directory AS (
      SELECT DISTINCT ON (f.filter, artist) f.filter, artist, p.last_action,
             max(s.block) OVER (PARTITION BY f.filter, artist) AS latest,
             contract, token_id, platform,
             coalesce(nullif(m.name, ''), c.name || ' #' || token_id) AS title
      FROM candidates s JOIN participants p USING (artist)
      CROSS JOIN LATERAL (${filters}) f(filter)
      LEFT JOIN token_metadata m USING (contract, token_id)
      LEFT JOIN ${schema}.collections c ON c.collection = s.contract
      WHERE ${live}
      ORDER BY f.filter, artist, ${hasPreview} DESC, s.block DESC NULLS LAST, contract, token_id
    )`
}

/**
 * Works per participant. Wallet pages and directory covers must agree even when
 * all we have is historical mint data or stored media from an artist's
 * collection.
 */
export const artistCandidatesSql = `
  , candidates AS (
    SELECT s.* FROM sources s JOIN participants r ON r.artist = s.artist
    UNION ALL
    SELECT m.contract, m.token_id, f.creator, f.platform, NULL, NULL, 4
    FROM participants r JOIN factories f ON f.creator = r.artist
    JOIN token_metadata m ON m.contract = f.collection
    WHERE m.token_id ~ '^(0|[1-9][0-9]{0,77})$'
      AND (m.image_url IS NOT NULL OR m.animation_url IS NOT NULL)
  )`

/** Every column stored in `artists_directory`, in table order. */
export function artistsDirectorySnapshot(from: DirectorySources) {
  const { sources } = worksDirectorySql(from)
  return `${sources}${artistsDirectorySql(from, "SELECT 'all' UNION ALL SELECT s.platform")}
    SELECT d.filter, d.artist, ${displayName("d")} AS display_name,
           d.last_action::bigint AS last_action, d.latest::bigint AS latest,
           d.contract, d.token_id, d.platform, d.title
    FROM directory d LEFT JOIN ens_identities e ON e.address = d.artist`
}

/** Tables whose changes can change either directory. */
export const directorySourceTables = (schema: string) => [
  ...["artist_tokens", "token_metadata", "token_owners", "ens_identities",
    "fnd_collections_seed", "fnd_shared_mints_seed"].map((table) => `public.${table}`),
  ...["fnd_collections", "mint_creators", "tl_creators", "collections", "collection_tokens",
    "fnd_artist_tokens", "srv2_artist_tokens", "token_ownership", "pnd_houses", "pnd_auctions",
    "fnd_auctions", "fnd_buy_nows", "fnd_sales", "catalog_contracts", "catalog_tokens",
    "catalog_ranges"].map((table) => `${schema}.${table}`),
]
