-- Migration 0003: enable Row-Level Security on user-data tables.
--
-- The application always uses the service_role key server-side, which bypasses
-- RLS. This migration is defence-in-depth: it ensures that if any code path
-- accidentally uses the anon key, no cross-user data can be read or written.
--
-- devsignal_cache: cache_key has the form "sigmem:<userId>" or "<prefix>:<key>".
--   Only signal-memory rows (sigmem:*) carry private user data. The policy
--   blocks anon/authenticated reads on those rows; all other rows (report cache
--   etc.) remain readable.
-- devsignal_read_snapshots: has an explicit user_id column; policy is simple.
--
-- Run in the Supabase SQL editor (once).

-- ── devsignal_cache ──────────────────────────────────────────────────────────

ALTER TABLE devsignal_cache ENABLE ROW LEVEL SECURITY;

-- Block any non-service-role access to private signal memory rows.
-- (service_role bypasses RLS automatically; these policies only bind anon/auth.)
CREATE POLICY "no_anon_read_sigmem" ON devsignal_cache
  FOR SELECT
  USING (cache_key NOT LIKE 'sigmem:%');

CREATE POLICY "no_anon_write_sigmem" ON devsignal_cache
  FOR ALL
  USING (cache_key NOT LIKE 'sigmem:%');

-- ── devsignal_read_snapshots ─────────────────────────────────────────────────

ALTER TABLE devsignal_read_snapshots ENABLE ROW LEVEL SECURITY;

-- Only the owning user may read their own snapshots (when using the anon key).
-- service_role still has unrestricted access for the cron rescan job.
CREATE POLICY "owner_read_snapshots" ON devsignal_read_snapshots
  FOR SELECT
  USING (user_id = auth.uid()::text);

CREATE POLICY "owner_write_snapshots" ON devsignal_read_snapshots
  FOR ALL
  USING (user_id = auth.uid()::text);
