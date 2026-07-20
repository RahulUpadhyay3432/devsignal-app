-- Migration 0008: per-customer MCP keys + metering.
--
-- Replaces the single shared MCP_API_KEY with per-user keys so agent tool-calls can be
-- ATTRIBUTED to a customer + metered (the parked monetization foundation, and the
-- prerequisite for per-customer agent-intent capture in 0009). We store only the SHA-256
-- HASH of each key, never the key itself (shown once at mint time, like a GitHub PAT).
--
-- service_role (the app's server key) bypasses RLS. Enabling RLS with NO policies means
-- anon/authenticated keys are fully blocked; the key store is touched only server-side.
-- Run once in the Supabase SQL editor.

create table if not exists devsignal_mcp_keys (
  key_hash     text primary key,               -- sha256(the key); the key itself is never stored
  user_id      text not null,                  -- the DevSignal user this key belongs to
  label        text not null default '',       -- a human label ("Claude Desktop", "prod")
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,                     -- bumped on each authenticated MCP call (metering)
  call_count   bigint not null default 0,       -- total calls made with this key (metering)
  revoked      boolean not null default false   -- a revoked key is rejected, kept for the audit trail
);

alter table devsignal_mcp_keys enable row level security;
-- No policies on purpose => only the service_role (which bypasses RLS) can touch it.

create index if not exists devsignal_mcp_keys_user on devsignal_mcp_keys (user_id);
