-- Migration 0006: the cross-customer outcome loop (Phase 2, the moat).
--
-- A PSEUDONYMIZED, append/upsert outcomes store. It holds only a signal SHAPE +
-- a coarse product segment + the result (won/lost). It carries NO company names
-- and NO user id in the clear: `dedupe_key` is a SALTED one-way hash
-- sha256(OUTCOMES_SALT:userId:accountId) used purely to keep re-syncs idempotent
-- (so the same account is never double counted). Pseudonymized, not anonymized:
-- without the salt, re-identification is infeasible. This is the proprietary data
-- that compounds across customers and lets conversion_likelihood predict which
-- signal shapes actually convert.
--
-- service_role (the app's server key) bypasses RLS. Enabling RLS with NO policies
-- means anon/authenticated keys are fully blocked — this is aggregate cross-user
-- data, never client-readable. Run once in the Supabase SQL editor.

create table if not exists devsignal_outcomes (
  dedupe_key        text primary key,            -- sha256(userId:accountId): one-way, idempotency only
  segment           text not null default '',    -- coarse product category, lowercased
  fit_band          text not null default 'unknown',
  facet_kinds       text[] not null default '{}',-- sorted subset of engagement|hiring|competitor|trigger|fit
  conviction_bucket text not null default 'mid', -- low <40 | mid 40-69 | high 70+
  shape_key         text not null,               -- stable hash of {fit_band, facet_kinds, conviction_bucket}
  result            text not null,               -- 'won' | 'lost'
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

alter table devsignal_outcomes enable row level security;
-- No policies on purpose => only the service_role (which bypasses RLS) can touch it.

create index if not exists devsignal_outcomes_seg_fit on devsignal_outcomes (segment, fit_band);
create index if not exists devsignal_outcomes_shape on devsignal_outcomes (shape_key);
