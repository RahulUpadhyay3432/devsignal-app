// Persistent chat threads — the Companion remembers conversations across sessions.
// Stored as one per-user row in devsignal_cache under a `sigmem:`-prefixed key so
// the existing RLS policy (blocks `sigmem:%` from the anon key) already protects
// it, and so loadMemory's exact-match query never picks it up (no hot-path bloat).
// The thread shape is owned by the client; this layer round-trips opaque JSON.

import "server-only";
import { getServiceClient, CACHE_TABLE, isSupabaseConfigured } from "@/lib/supabase";

const NEVER = "2999-01-01T00:00:00.000Z";
const MAX_THREADS = 30;
const localChat = new Map<string, unknown[]>(); // fallback when Supabase isn't configured

const chatKey = (userId: string) => `sigmem:${userId}:chat`;

export async function loadChat(userId: string): Promise<unknown[]> {
  const supa = getServiceClient();
  if (!supa) return localChat.get(userId) ?? [];
  try {
    const { data } = await supa
      .from(CACHE_TABLE)
      .select("response_data")
      .eq("cache_key", chatKey(userId))
      .maybeSingle();
    const threads = (data?.response_data as { threads?: unknown[] } | null)?.threads;
    return Array.isArray(threads) ? threads : [];
  } catch {
    return [];
  }
}

export async function saveChat(userId: string, threads: unknown[]): Promise<void> {
  const capped = Array.isArray(threads) ? threads.slice(0, MAX_THREADS) : [];
  localChat.set(userId, capped);
  if (!isSupabaseConfigured()) return;
  const supa = getServiceClient();
  if (!supa) return;
  try {
    await supa.from(CACHE_TABLE).upsert(
      {
        cache_key: chatKey(userId),
        provider: "signal-chat",
        response_data: { threads: capped } as unknown as Record<string, unknown>,
        created_at: new Date().toISOString(),
        expires_at: NEVER,
      },
      { onConflict: "cache_key" },
    );
  } catch { /* a failed write just means this thread isn't remembered */ }
}
