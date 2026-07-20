-- Migration 0007: Community Pulse (ingestion + metrics layer).
--
-- A local GitHub community-health store. A local script (npm run scan:community)
-- reads a repo's community, star velocity, issue response health, a contributor
-- ladder, and themes, and writes these three tables. It runs LOCALLY only (the
-- scan exceeds Vercel's serverless CPU budget), via the service-role key.
--
-- service_role (the app's server key) bypasses RLS. Enabling RLS with NO policies
-- means anon/authenticated keys are fully blocked. There is no per-user UI on this
-- data yet, so it stays server-only until a surface is built.
--
-- NOTE the account link: DevSignal has no relational accounts table (accounts are
-- per-user JSON keyed by companyId() strings, e.g. "acct_ramp"). So `account_key`
-- holds that deterministic companyId() slug, the real join key into a user's JSON
-- accounts, and is null when no company resolves. It is NOT a uuid foreign key.
--
-- Run once in the Supabase SQL editor (the service-role REST connection cannot run DDL).

create table if not exists devsignal_community_scans (
  id                            uuid primary key default gen_random_uuid(),
  repo                          text not null,                       -- "owner/repo"
  scan_day                      date not null default current_date,  -- idempotency: one scan row per repo per calendar day
  scanned_at                    timestamptz not null default now(),
  stars_total                   int,
  forks                         int,
  open_issues                   int,
  star_velocity_90d             int,                                 -- stars in the last 90 days (from the sampled, most-recent stargazers)
  median_first_response_hours   numeric,                             -- median hours to the first non-author comment on an issue
  pct_answered_by_community     numeric,                             -- share of answered issues whose first responder is NOT a maintainer
  analysis                      jsonb,                               -- reserved for a future LLM pass; null today
  raw                           jsonb,                               -- compact counts snapshot (what was sampled)
  unique (repo, scan_day)
);

create table if not exists devsignal_community_people (
  id                uuid primary key default gen_random_uuid(),
  scan_id           uuid not null references devsignal_community_scans(id) on delete cascade,
  login             text not null,
  name              text,
  company_resolved  text,                                            -- clean company name, or null (person / school / unknown)
  account_key       text,                                            -- companyId() slug, joins to a user's JSON accounts; null when unresolved
  ladder_tier       text not null check (ladder_tier in ('observer','participant','contributor')),
  events_count      int not null default 0,
  last_active_at    timestamptz,
  evidence          jsonb not null default '[]'::jsonb              -- [{type,url,date}] the real activity behind the tier
);

create table if not exists devsignal_community_themes (
  id            uuid primary key default gen_random_uuid(),
  scan_id       uuid not null references devsignal_community_scans(id) on delete cascade,
  theme         text not null,                                       -- an issue label
  count         int not null default 0,
  example_urls  text[] not null default '{}'
);

alter table devsignal_community_scans enable row level security;
alter table devsignal_community_people enable row level security;
alter table devsignal_community_themes enable row level security;
-- No policies on purpose => only the service_role (which bypasses RLS) can touch these.

create index if not exists devsignal_community_scans_repo_day on devsignal_community_scans (repo, scan_day);
create index if not exists devsignal_community_people_scan on devsignal_community_people (scan_id);
create index if not exists devsignal_community_themes_scan on devsignal_community_themes (scan_id);
