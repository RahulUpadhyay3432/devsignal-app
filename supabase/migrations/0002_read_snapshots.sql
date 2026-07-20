-- Read snapshots — one row per rescan, append-only.
--
-- Baseline = the ReadResult stored in signal_memory.baseline.readResult (snapshot zero).
-- Every rescan via runRescan() appends a new row here.
-- computeDelta() diffs the latest snapshot against the one before it.
--
-- Run in the Supabase SQL editor; the app's service-role connection cannot run DDL.

create table if not exists devsignal_read_snapshots (
  id              uuid primary key default gen_random_uuid(),
  user_id         text not null,
  repo_full_name  text not null,
  snapshot        jsonb not null,
  created_at      timestamptz not null default now()
);

comment on table devsignal_read_snapshots is
  'Append-only read pipeline snapshots. One row per rescan per user. The latest row is the basis for the next delta computation.';

create index if not exists devsignal_read_snapshots_user_repo_created
  on devsignal_read_snapshots (user_id, repo_full_name, created_at desc);
