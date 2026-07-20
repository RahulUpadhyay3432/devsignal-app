// POST /api/signal/reset — the user-facing "Start over".
//
// Wipes ALL of the CALLING user's own data so they can analyze a new company from a clean
// slate. Authed, self-only (never a blanket wipe), and confirm-gated (body must carry
// { confirm: true }) so it can't fire by accident. Production-safe by design — this is a
// real product feature, unlike /api/dev/reset which is dev-only.
//
// Clears: the signal-memory doc (baseline, scans, accounts, delta, scorecard, funding,
// playbook, customers …), the persisted chat threads, the read snapshots, and this user's
// rows in the anonymized outcomes pool. After a 200 the client reloads and the account is
// indistinguishable from a brand-new sign-in -> the first-run read flow.

import { NextRequest, NextResponse } from "next/server";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { getServiceClient, CACHE_TABLE } from "@/lib/supabase";
import { SNAPSHOTS_TABLE } from "@/lib/signal/snapshots";
import { loadMemory } from "@/lib/signal/memory";
import { clearOutcomesForUser } from "@/lib/signal/outcomes";

export const maxDuration = 20;

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { confirm?: unknown };
  if (body?.confirm !== true) {
    return NextResponse.json({ error: "Confirmation required." }, { status: 400 });
  }

  const supa = getServiceClient();
  if (!supa) return NextResponse.json({ error: "Database not configured." }, { status: 503 });

  const deleted: Record<string, number> = {};

  // Outcomes first — the rows carry no user id, so we need the account ids BEFORE the
  // memory doc is wiped to recompute their dedupe keys. Best-effort.
  try {
    const mem = await loadMemory(userId);
    await clearOutcomesForUser(userId, Object.keys(mem.accounts ?? {}));
  } catch { /* best-effort */ }

  // Memory doc + persisted chat threads (separate cache key).
  const { count: memCount, error: memErr } = await supa
    .from(CACHE_TABLE)
    .delete({ count: "exact" })
    .in("cache_key", [`sigmem:${userId}`, `sigmem:${userId}:chat`]);
  if (memErr) console.warn("[signal/reset] mem delete:", memErr.message);
  deleted.memory = memCount ?? 0;

  // Read snapshots (rescan history).
  const { count: snapCount, error: snapErr } = await supa
    .from(SNAPSHOTS_TABLE)
    .delete({ count: "exact" })
    .eq("user_id", userId);
  if (snapErr) console.warn("[signal/reset] snapshots delete:", snapErr.message);
  deleted.snapshots = snapCount ?? 0;

  console.log(`[signal/reset] user=${userId}`, deleted);
  return NextResponse.json({ ok: true, deleted });
}
