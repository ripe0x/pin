-- Keep what is known about a token apart from attempts to learn it.
--
-- fetched_at and fetch_attempts keep their meaning: when somebody last tried,
-- and how many scheduled tries in a row found nothing. The content columns and
-- `burned` are the last definitive answer. All writers go through
-- packages/token-metadata/src/store.ts.
--
-- Nullable columns without defaults, so existing rows are not rewritten and
-- code from before this migration keeps working.
ALTER TABLE token_metadata
  -- When the read behind the current answer started. An answer from an older
  -- read never replaces it. Null on rows written before this migration.
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
  -- When the worker should try again. Null until an attempt fails.
  ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ,
  -- Why the last attempt gave no answer. Cleared by a definitive one.
  ADD COLUMN IF NOT EXISTS last_error TEXT;

-- Creator lookups used to store provider failures as "no creator" for 30 days.
DELETE FROM cache_entries WHERE key LIKE 'token-creator:%' AND value = '{"v": null}';
