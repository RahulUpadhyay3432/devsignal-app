-- Migration 0005: optimistic-locking version column on devsignal_cache.
--
-- The per-user signal-memory doc (key sigmem:<userId>) is read-modify-written by
-- several routes plus the daily cron rescan. Without a version, two concurrent
-- writers can silently lose each other's updates (e.g. the cron writes lastDelta
-- while the user changes an account status). This adds a monotonic `version`
-- column; the app's mutateMemory() does a compare-and-set on it and retries on a
-- clash. Existing rows default to 0. Until this runs, the app degrades safely to
-- plain last-write-wins (its prior behaviour) — so it is safe to deploy first.
--
-- Run in the Supabase SQL editor.

ALTER TABLE devsignal_cache ADD COLUMN IF NOT EXISTS version bigint NOT NULL DEFAULT 0;

-- Verify:
--   SELECT column_name FROM information_schema.columns
--   WHERE table_name = 'devsignal_cache' AND column_name = 'version';
--   -- expect one row.
