-- Public presentation only. A cleared page retains its revision so a prior
-- signature cannot restore an older selection.
CREATE TABLE IF NOT EXISTS public.artist_pages (
  address text PRIMARY KEY CHECK (address ~ '^0x[0-9a-f]{40}$'),
  revision integer NOT NULL CHECK (revision > 0),
  selection jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS artist_pages_recent ON public.artist_pages (updated_at DESC)
  WHERE selection IS NOT NULL;
