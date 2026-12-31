import { FOUNDATION_NFT, MAINNET_CHAIN_ID } from "@pin/addresses"
import {
  artistCandidatesSql, artistsDirectorySql, newestWorks as newest, solitudeArtist, workTies as ties, worksDirectorySql,
} from "@pin/shared"
import { pageSize, type BrowseQuery, type Directory } from "./browse"
import { INDEXER_SCHEMA as schema } from "./indexer-schema"

export type BrowseRow = {
  artist: string | null
  display_name: string | null
  contract: string | null
  token_id: string | null
  title: string | null
  image_url: string | null
  animation_url: string | null
  platform: string
  block: string | null
  total: number
  seller: string | null
  price: string | null
  has_bid: boolean | null
}

const foundation = FOUNDATION_NFT[MAINNET_CHAIN_ID].toLowerCase()
const from = { schema, foundation }
const { sources, live, works } = worksDirectorySql(from)

const artists = artistsDirectorySql(from, "SELECT $1::text WHERE $1 = 'all' OR s.platform = $1")

// $1 is a lowercase wallet. Inline this single row even though both branches
// reference it. Otherwise Postgres joins the entire mint history to one
// wallet and can hash all of token_metadata before discarding unrelated rows.
export const storedArtistTokensSql = `${sources}, participants AS NOT MATERIALIZED (SELECT $1::text AS artist)
  ${artistCandidatesSql}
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

export const listedArtistsStatement = { text: `${sources}${artists} SELECT artist FROM directory ORDER BY artist`, values: ["all"] }

// Read the original alongside the visible page only. Thumbnail delivery
// is optional and must never be the only source of a directory preview.
const media = `CASE WHEN NOT m.burned THEN m.image_url END AS image_url,
    CASE WHEN NOT m.burned AND nullif(m.image_url, '') IS NULL THEN m.animation_url END AS animation_url`
const results = "FROM results r LEFT JOIN token_metadata m USING (contract, token_id)"
const auctions = `
  SELECT r.*, ${media}, a.seller, a.price, a.has_bid ${results}
  LEFT JOIN LATERAL (
    SELECT seller, first_bid_time > 0 AS has_bid,
           (CASE WHEN first_bid_time > 0 THEN amount ELSE reserve_price END)::text AS price
    FROM ${schema}.pnd_auctions
    WHERE token_contract = r.contract AND token_id::text = r.token_id AND status = 'active'
      AND (end_time = 0 OR end_time > extract(epoch FROM now()))
    ORDER BY end_time, id LIMIT 1
  ) a ON true`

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
  ${people ? `SELECT r.*, ${media} ${results}` : auctions}
  ORDER BY ${ordering(kind, query.sort)}`
  return { text, values: [query.platform, query.q, pageSize, (query.page - 1) * pageSize, solitudeArtist.name] }
}

// Read the worker's stored directories (migrations 033, 035). Same rows, order
// and matching rules as browseStatement, without rebuilding either for each
// visit. Auctions still join live.
export function directoryStatement(kind: Directory, query: BrowseQuery) {
  const values: (string | number)[] = [pageSize, (query.page - 1) * pageSize]
  const bind = (value: string) => "$" + values.push(value)
  // Escape LIKE wildcards so % and _ in a search stay literal.
  const contains = (term: string) => bind("%" + term.toLowerCase().replace(/[\\%_]/g, "\\$&") + "%")
  const order = ordering(kind, query.sort)

  if (kind === "artists") {
    const where = [`filter = ${bind(query.platform)}`]
    if (query.q) {
      const term = contains(query.q)
      where.push(`(lower(display_name) LIKE ${term} OR artist LIKE ${term})`)
    }
    // A few hundred rows per filter, so counting them here is free.
    const text = `WITH results AS (
      SELECT *, count(*) OVER ()::int AS total FROM artists_directory
      WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT $1 OFFSET $2
    )
    SELECT r.*, ${media} ${results} ORDER BY ${order}`
    return { text, values }
  }

  const where: string[] = []
  if (query.platform !== "all") where.push(`platform = ${bind(query.platform)}`)
  let total = "count(*) OVER ()::int"
  let turn = `row_number() OVER (PARTITION BY coalesce(artist, contract) COLLATE "C" ORDER BY ${recentPreview})`
  if (query.q) {
    const term = contains(query.q)
    where.push(`(search LIKE ${term} OR token_id = ${bind(query.q.replace(/^#/, ""))})`)
  } else {
    // Counting and ranking the whole directory is most of the work of showing
    // one page of it. The worker already did both.
    total = `(SELECT (totals->>${bind(query.platform)}::text)::int FROM works_directory_state)`
    turn = query.platform === "all" ? "artist_turn" : "platform_turn"
  }
  const text = `WITH results AS (
    SELECT * FROM (
      SELECT contract, token_id, artist, display_name, platform, block, position, title, preview,
             ${query.q ? `${total} AS total, ` : ""}${turn} AS artist_turn
      FROM works_directory ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ) found ORDER BY ${order} LIMIT $1 OFFSET $2
  )
  ${query.q ? auctions : auctions.replace("SELECT r.*", `SELECT r.*, ${total} AS total`)}
  ORDER BY ${order}`
  return { text, values }
}
