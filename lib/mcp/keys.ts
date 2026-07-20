// Per-customer MCP key store. We store only the SHA-256 hash of each key (the plaintext
// is shown once at mint time and never persisted). Server-only: touched by the MCP auth
// path + the authed key-management route, never a client. Safe-degrades: with no Supabase
// configured every function is a no-op, so the legacy shared MCP_API_KEY still works.

import "server-only";
import { createHash, randomBytes } from "crypto";
import { getServiceClient } from "@/lib/supabase";

const TABLE = "devsignal_mcp_keys";
const PREFIX = "dsk_";

export function hashKey(key: string): string {
  return createHash("sha256").update(key.trim()).digest("hex");
}

export interface KeyRecord {
  userId: string;
  revoked: boolean;
}

/** Look up a presented key by its hash. Returns null when absent or on any error. */
export async function lookupKey(keyHash: string): Promise<KeyRecord | null> {
  const supa = getServiceClient();
  if (!supa) return null;
  const { data, error } = await supa.from(TABLE).select("user_id, revoked").eq("key_hash", keyHash).maybeSingle();
  if (error || !data) return null;
  return { userId: String(data.user_id), revoked: !!data.revoked };
}

/** Best-effort metering: bump last_used_at + call_count. Never throws. */
export async function bumpKeyUsage(keyHash: string): Promise<void> {
  const supa = getServiceClient();
  if (!supa) return;
  try {
    // Read-modify-write the counter (no RPC needed; a small race is acceptable for metering).
    const { data } = await supa.from(TABLE).select("call_count").eq("key_hash", keyHash).maybeSingle();
    const next = (typeof data?.call_count === "number" ? data.call_count : Number(data?.call_count ?? 0)) + 1;
    await supa.from(TABLE).update({ last_used_at: new Date().toISOString(), call_count: next }).eq("key_hash", keyHash);
  } catch { /* metering is best-effort */ }
}

/** Mint a new key for a user. Returns the PLAINTEXT key ONCE (only its hash is stored). */
export async function mintKey(userId: string, label: string): Promise<{ key: string } | { error: string }> {
  const supa = getServiceClient();
  if (!supa) return { error: "Key store is not configured." };
  const key = `${PREFIX}${randomBytes(24).toString("base64url")}`;
  const { error } = await supa.from(TABLE).insert({
    key_hash: hashKey(key), user_id: userId, label: (label || "").slice(0, 60), created_at: new Date().toISOString(),
  });
  if (error) return { error: error.message };
  return { key };
}

export interface KeyListItem {
  masked: string;        // "dsk_...last6ofhash" — enough to identify, never the real key
  label: string;
  createdAt: string | null;
  lastUsedAt: string | null;
  callCount: number;
  revoked: boolean;
}

/** List a user's keys (metadata only; the plaintext key is never recoverable). */
export async function listKeys(userId: string): Promise<KeyListItem[]> {
  const supa = getServiceClient();
  if (!supa) return [];
  const { data } = await supa.from(TABLE)
    .select("key_hash, label, created_at, last_used_at, call_count, revoked")
    .eq("user_id", userId).order("created_at", { ascending: false });
  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
    masked: `${PREFIX}...${String(r.key_hash).slice(-6)}`,
    label: String(r.label ?? ""),
    createdAt: (r.created_at as string) ?? null,
    lastUsedAt: (r.last_used_at as string) ?? null,
    callCount: Number(r.call_count ?? 0),
    revoked: !!r.revoked,
  }));
}

/** Revoke a user's key by its masked suffix (the last 6 of the hash), or all their keys. */
export async function revokeKey(userId: string, maskedSuffix?: string): Promise<number> {
  const supa = getServiceClient();
  if (!supa) return 0;
  const { data } = await supa.from(TABLE).select("key_hash").eq("user_id", userId).eq("revoked", false);
  const rows = (data ?? []) as Array<{ key_hash: string }>;
  const targets = maskedSuffix
    ? rows.filter((r) => r.key_hash.endsWith(maskedSuffix)).map((r) => r.key_hash)
    : rows.map((r) => r.key_hash);
  if (!targets.length) return 0;
  const { error } = await supa.from(TABLE).update({ revoked: true }).in("key_hash", targets);
  return error ? 0 : targets.length;
}
