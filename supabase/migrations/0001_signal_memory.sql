-- Signal Scorer memory — dedicated table (production upgrade).
--
-- The app currently persists each user's memory as a JSON document in the
-- existing `devsignal_cache` table (key `sigmem:<userId>`), because the app's
-- service-role REST connection can't run DDL. Run this in the Supabase SQL
-- editor to graduate to a dedicated table, then point lib/signal/memory.ts's
-- loadMemory/saveMemory at it (one-function change — the rest is storage-agnostic).
--
-- Design: one row per user holding the whole memory document. Normalized columns
-- (accounts / outreach as their own tables) are noted below if you outgrow this.

create table if not exists signal_memory (
  user_id    text primary key,
  memory     jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

comment on table signal_memory is
  'Per-user Signal Scorer memory: ICP + refinements, every account surfaced with score and dates, per-account status (pursued/contacted/dismissed/won), outreach log, and the won-signal tally that drives adaptive scoring.';

-- Service-role-only access (the app reads/writes server-side). Enable RLS and
-- add policies if you ever expose this to the anon client.
-- alter table signal_memory enable row level security;

-- ── Optional normalized form (if the JSON document grows unwieldy) ────────────
-- create table if not exists signal_accounts (
--   user_id     text not null,
--   account_id  text not null,
--   name        text not null,
--   score       int  not null,
--   status      text not null default 'new',   -- new|pursued|contacted|dismissed|won
--   signals     text[] not null default '{}',
--   first_seen  timestamptz not null default now(),
--   last_seen   timestamptz not null default now(),
--   primary key (user_id, account_id)
-- );
-- create table if not exists signal_outreach (
--   id          uuid primary key default gen_random_uuid(),
--   user_id     text not null,
--   account_id  text not null,
--   channel     text not null,
--   outcome     text,
--   at          timestamptz not null default now()
-- );
