-- A stored copy of the /works directory, so a search reads an index instead of
-- rebuilding about 240k rows. The worker task refresh-works-directory is the
-- only writer. The web app uses it only while works_directory_state is fresh.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS works_directory (
  contract     TEXT NOT NULL,
  token_id     TEXT NOT NULL,
  artist       TEXT,
  display_name TEXT,
  platform     TEXT NOT NULL,
  block        BIGINT,
  position     BIGINT,
  title        TEXT,
  preview      BOOLEAN NOT NULL,
  -- Lowercase title, artist name, artist address and contract, one per line.
  search       TEXT NOT NULL,
  PRIMARY KEY (contract, token_id)
);

CREATE INDEX IF NOT EXISTS works_directory_search_idx
  ON works_directory USING gin (search gin_trgm_ops);
CREATE INDEX IF NOT EXISTS works_directory_token_id_idx ON works_directory (token_id);

-- One row: which indexer schema the copy came from, and when.
CREATE TABLE IF NOT EXISTS works_directory_state (
  id             BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  indexer_schema TEXT NOT NULL,
  refreshed_at   TIMESTAMPTZ NOT NULL
);
