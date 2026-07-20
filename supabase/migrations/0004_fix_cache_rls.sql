-- Migration 0004: fix devsignal_cache RLS (0003 did not take effect on this table).
--
-- Verified 2026-06-21: the PUBLIC anon key could still read sigmem:* rows from
-- devsignal_cache, while devsignal_read_snapshots was correctly locked down by
-- 0003. The anon key ships in the browser bundle, so this exposed every user's
-- signal memory cross-account. Most likely cause: a pre-existing PERMISSIVE
-- policy on this (older) table OR-ing the rows back in, so the 0003 policy looked
-- applied but never restricted anything.
--
-- This migration is idempotent and self-contained: it enables RLS, drops EVERY
-- existing policy on the table (clearing any allow-all leftover), then recreates
-- only the two intended ones. The app uses the service_role key server-side,
-- which bypasses RLS, so locking down anon does not affect normal operation.
--
-- Run in the Supabase SQL editor.

-- 1. Ensure RLS is enabled.
ALTER TABLE devsignal_cache ENABLE ROW LEVEL SECURITY;

-- 2. Drop every existing policy on the table (removes any permissive allow-all
--    that was overriding the sigmem block).
DO $$
DECLARE pol RECORD;
BEGIN
  FOR pol IN
    SELECT polname FROM pg_policy WHERE polrelid = 'devsignal_cache'::regclass
  LOOP
    EXECUTE format('DROP POLICY %I ON devsignal_cache', pol.polname);
  END LOOP;
END $$;

-- 3. Recreate only the intended policies. Private signal-memory rows (sigmem:*)
--    are blocked for anon/authenticated; all other rows (report cache etc.)
--    remain readable.
CREATE POLICY "no_anon_read_sigmem" ON devsignal_cache
  FOR SELECT
  USING (cache_key NOT LIKE 'sigmem:%');

CREATE POLICY "no_anon_write_sigmem" ON devsignal_cache
  FOR ALL
  USING (cache_key NOT LIKE 'sigmem:%');

-- 4. Verify after running (anon should return zero sigmem rows):
--    SELECT count(*) FROM devsignal_cache WHERE cache_key LIKE 'sigmem:%';
--    -- run as the anon role / from the app's anon client; expect 0.
