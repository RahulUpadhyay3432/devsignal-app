-- Migration 0009: agent-intent capture.
--
-- Records that an AI agent RESEARCHED a company/repo through DevSignal's MCP tools (the
-- honest agent-intent capture from your own tools, never scraped). One append-only
-- row per tool call: the tool, the subject it asked about, and the user it is attributed
-- to (from the per-customer key in 0008; null for the legacy shared key). This is the
-- start of a real demand signal: when agents start calling, "what they research" is here.
--
-- service_role bypasses RLS. RLS enabled with NO policies => server-only. Run once in the
-- Supabase SQL editor.

create table if not exists devsignal_agent_calls (
  id           uuid primary key default gen_random_uuid(),
  user_id      text,                            -- the DevSignal user the calling key belongs to (null = shared key)
  tool         text not null,                   -- verify | qualify_fit | detect_signal | find_buyers | read_repo | conversion_likelihood
  subject      text not null default '',        -- what was researched (a company, a repo, a list), for the demand view
  subject_kind text not null default '',        -- company | repo | list | buyers | conversion
  created_at   timestamptz not null default now()
);

alter table devsignal_agent_calls enable row level security;
-- No policies on purpose => only the service_role can read/write.

create index if not exists devsignal_agent_calls_user_time on devsignal_agent_calls (user_id, created_at desc);
