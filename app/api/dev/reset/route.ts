// POST /api/dev/reset — wipes ALL DevSignal state for the authenticated caller.
//
// SAFETY GATES:
//   1. Refuses with 403 when NODE_ENV === "production" unless ALLOW_DEV_RESET=true.
//   2. Only ever touches the calling user's own rows — never a blanket wipe.
//   3. Not listed in any navigation or public surface.
//
// After a successful reset the account is indistinguishable from a brand-new sign-in:
//   signal memory (sigmem:) row deleted → no baseline, no scans, no accounts, no delta
//   read snapshots deleted             → no rescan history
//
// The caller should reload the page after this returns 200.

import { NextRequest, NextResponse } from "next/server";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { getServiceClient, CACHE_TABLE } from "@/lib/supabase";
import { SNAPSHOTS_TABLE } from "@/lib/signal/snapshots";

export async function POST(req: NextRequest): Promise<Response> {
  // Gate 1: environment check
  const isDev = process.env.NODE_ENV !== "production";
  const explicitlyAllowed = process.env.ALLOW_DEV_RESET === "true";
  if (!isDev && !explicitlyAllowed) {
    return NextResponse.json({ error: "Not available in production." }, { status: 403 });
  }

  // Gate 2: must be authenticated
  const userId = await userIdFromRequest(req);
  if (!userId) {
    return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  }

  const supa = getServiceClient();
  if (!supa) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }

  const deleted: Record<string, number> = {};

  // Delete signal memory (baseline, scans, accounts, delta, scorecard, lastDigest …)
  const { count: memCount, error: memErr } = await supa
    .from(CACHE_TABLE)
    .delete({ count: "exact" })
    .eq("cache_key", `sigmem:${userId}`);
  if (memErr) console.warn("[dev/reset] mem delete error:", memErr.message);
  deleted.memory = memCount ?? 0;

  // Delete all read snapshots for this user
  const { count: snapCount, error: snapErr } = await supa
    .from(SNAPSHOTS_TABLE)
    .delete({ count: "exact" })
    .eq("user_id", userId);
  if (snapErr) console.warn("[dev/reset] snapshots delete error:", snapErr.message);
  deleted.snapshots = snapCount ?? 0;

  console.log(`[dev/reset] user=${userId}`, deleted);
  return NextResponse.json({ ok: true, deleted });
}
