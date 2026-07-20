// Snapshot persistence for the rescan engine.
// Each rescan appends a new row; the latest row is the baseline for the next diff.
// The devsignal_read_snapshots table must be created via
// supabase/migrations/0002_read_snapshots.sql before this runs.

import { getServiceClient } from "@/lib/supabase";
import type { ReadResult } from "@/lib/read/types";

export const SNAPSHOTS_TABLE = "devsignal_read_snapshots";

export async function saveSnapshot(
  userId: string,
  repoFullName: string,
  result: ReadResult,
): Promise<void> {
  const supa = getServiceClient();
  if (!supa) return;
  try {
    await supa.from(SNAPSHOTS_TABLE).insert({
      user_id: userId,
      repo_full_name: repoFullName,
      snapshot: result as unknown as Record<string, unknown>,
      created_at: new Date().toISOString(),
    });
  } catch { /* snapshot write failure is non-fatal */ }
}

export async function getLatestSnapshot(
  userId: string,
  repoFullName: string,
): Promise<{ result: ReadResult; createdAt: string } | null> {
  const supa = getServiceClient();
  if (!supa) return null;
  try {
    const { data } = await supa
      .from(SNAPSHOTS_TABLE)
      .select("snapshot, created_at")
      .eq("user_id", userId)
      .eq("repo_full_name", repoFullName)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data?.snapshot) return null;
    return { result: data.snapshot as ReadResult, createdAt: String(data.created_at) };
  } catch {
    return null;
  }
}
