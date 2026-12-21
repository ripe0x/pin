import { FOUNDATION_NFT, MAINNET_CHAIN_ID } from "@pin/addresses"
import { images, solitudeArtist, solitudeToken } from "./solitude-gallery"
import { zeroAddress } from "viem"
import { pageSize, type BrowseQuery, type Directory } from "./browse"
import { INDEXER_SCHEMA as schema } from "./indexer-schema"

export type BrowseRow = {
  artist: string | null
  display_name: string | null
  contract: string | null
  token_id: string | null
  title: string | null
  platform: string
  block: string | null
  total: number
  seller: string | null
  price: string | null
  has_bid: boolean | null
}

const foundation = FOUNDATION_NFT[MAINNET_CHAIN_ID].toLowerCase()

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
  OR (contract = '${solitudeToken}' AND token_id IN (${images.map((_, i) => `'${i + 1}'`).join(", ")})))`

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

// Only artist-side PND actions qualify. The worker's known_artists view
// also includes manual seeds and deployments on unrelated platforms.
// House owners create listings, even when selling an approved owner's work.
// Anyone can name a Surface owner, so require indexed owner confirmation.
const artists = `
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
  ), inventory AS (
    SELECT artist, platform, block FROM sources
    UNION ALL SELECT creator, platform, NULL FROM factories
    UNION ALL SELECT artist, 'surface', NULL FROM surface
  ), directory AS (
    SELECT artist, last_action, max(block) AS latest
    FROM participants LEFT JOIN inventory USING (artist)
    WHERE $1 = 'all' OR platform = $1
    GROUP BY artist, last_action
  )`

// Wallet pages and directory covers must agree even when all we have
// is historical mint data or stored media from an artist's collection.
const artistCandidates = `
  , candidates AS (
    SELECT s.* FROM sources s JOIN results r ON r.artist = s.artist
    UNION ALL
    SELECT m.contract, m.token_id, f.creator, f.platform, NULL, NULL, 4
    FROM results r JOIN factories f ON f.creator = r.artist
    JOIN token_metadata m ON m.contract = f.collection
    WHERE m.token_id ~ '^(0|[1-9][0-9]{0,77})$'
      AND (m.image_url IS NOT NULL OR m.animation_url IS NOT NULL)
  )`

// $1 is a lowercase wallet. Preserve the platform tags used by Studio.
export const storedArtistTokensSql = `${sources}, results AS (SELECT $1::text AS artist)
  ${artistCandidates}
  SELECT DISTINCT ON (contract, token_id) contract, token_id,
         CASE s.platform
           WHEN 'foundation' THEN CASE WHEN contract = '${foundation}' THEN 'fnd-shared' ELSE 'fnd-collection' END
           WHEN 'superrare' THEN 'srv2-shared'
           WHEN 'other' THEN 'sovereign'
           ELSE s.platform END AS platform,
         s.block AS mint_block, s.position AS mint_log_index
  FROM candidates s LEFT JOIN token_metadata m USING (contract, token_id)
  WHERE ${live}
  ORDER BY contract, token_id, s.priority, s.block, s.position, s.platform`

const covers = `${artistCandidates}, covers AS (
    SELECT DISTINCT ON (artist) artist, contract, token_id, platform,
           coalesce(nullif(m.name, ''), c.name || ' #' || token_id) AS title
    FROM candidates s LEFT JOIN token_metadata m USING (contract, token_id)
    LEFT JOIN ${schema}.collections c ON c.collection = s.contract
    WHERE ($1 = 'all' OR s.platform = $1) AND ${live}
    ORDER BY artist, ${hasPreview} DESC, block DESC NULLS LAST, contract, token_id
  )
  SELECT r.*, c.contract, c.token_id, c.platform, c.title FROM results r LEFT JOIN covers c USING (artist)`

const auctions = `
  SELECT r.*, a.seller, a.price, a.has_bid FROM results r
  LEFT JOIN LATERAL (
    SELECT seller, first_bid_time > 0 AS has_bid,
           (CASE WHEN first_bid_time > 0 THEN amount ELSE reserve_price END)::text AS price
    FROM ${schema}.pnd_auctions
    WHERE token_contract = r.contract AND token_id::text = r.token_id AND status = 'active'
      AND (end_time = 0 OR end_time > extract(epoch FROM now()))
    ORDER BY end_time, id LIMIT 1
  ) a ON true`

const ties = 'contract COLLATE "C", length(token_id), token_id COLLATE "C"'
const newest = "block DESC NULLS LAST, position DESC, " + ties
const recentPreview = "preview DESC, " + newest

function ordering(kind: Directory, sort: string) {
  if (kind === "artists") {
    if (sort === "activity") return "last_action DESC, artist"
    if (sort === "recent") return "latest DESC NULLS LAST, artist"
    return "lower(display_name) ASC NULLS LAST, artist"
  }
  if (sort === "title") return "lower(title) NULLS LAST, " + ties
  if (sort === "oldest") return "block ASC NULLS LAST, position ASC, " + ties
  return sort === "artists" ? "artist_turn, " + recentPreview : newest
}

// All user text is bound. strpos treats % and _ literally, including in ENS labels.
export function browseStatement(kind: Directory, query: BrowseQuery) {
  const people = kind === "artists"
  // Rank the filtered set before pagination. For unattributed works the
  // contract is the only available grouping, never the current seller.
  const rank = !people && query.sort === "artists"
    ? `, row_number() OVER (PARTITION BY coalesce(artist, contract) COLLATE "C" ORDER BY ${recentPreview}) AS artist_turn`
    : ""
  const text = `${sources}${people ? artists : works}, named AS (
    SELECT d.*, CASE WHEN d.artist = 'anton-dubrovin' THEN $5::text ELSE e.ens_name END AS display_name
    FROM directory d
    LEFT JOIN ens_identities e ON e.address = d.artist
    ${people ? "" : "WHERE $1 = 'all' OR d.platform = $1"}
  ), counted AS (
    SELECT *, count(*) OVER ()::int AS total${rank} FROM named
    WHERE $2 = '' OR strpos(lower(display_name), lower($2)) > 0
      OR strpos(artist, lower($2)) > 0
      ${people ? "" : `OR strpos(lower(title), lower($2)) > 0 OR strpos(contract, lower($2)) > 0
        OR token_id = regexp_replace($2, '^#', '')`}
  ), results AS (
    SELECT * FROM counted WHERE total > $4::bigint
    ORDER BY ${ordering(kind, query.sort)} LIMIT $3 OFFSET $4
  )
  ${people ? covers : auctions}
  ORDER BY ${ordering(kind, query.sort)}`
  return { text, values: [query.platform, query.q, pageSize, (query.page - 1) * pageSize, solitudeArtist.name] }
}
