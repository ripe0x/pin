-- Let a directory page read only its own rows. The worker's
-- refresh-works-directory task fills all of this in the same transaction as
-- works_directory. Until its first run after this migration the new columns are
-- empty and the web app keeps using the live query.

ALTER TABLE works_directory
  -- Position of a work within its artist, for "Recent by artist": across every
  -- platform, and within the work's own platform.
  ADD COLUMN IF NOT EXISTS artist_turn INTEGER,
  ADD COLUMN IF NOT EXISTS platform_turn INTEGER;

-- "More from this artist" on a work's page.
CREATE INDEX IF NOT EXISTS works_directory_artist_idx
  ON works_directory (artist, contract, block DESC NULLS LAST, position DESC);

-- The /artists directory: one row per artist and platform filter, including
-- 'all', with the work shown as that artist's cover.
CREATE TABLE IF NOT EXISTS artists_directory (
  filter       TEXT NOT NULL,
  artist       TEXT NOT NULL,
  display_name TEXT,
  last_action  BIGINT,
  latest       BIGINT,
  contract     TEXT NOT NULL,
  token_id     TEXT NOT NULL,
  platform     TEXT NOT NULL,
  title        TEXT,
  PRIMARY KEY (filter, artist)
);

ALTER TABLE works_directory_state
  -- Works per platform filter, including 'all'. Null until the first refresh
  -- after this migration, which is how the web app knows the rest is filled.
  ADD COLUMN IF NOT EXISTS totals JSONB;
