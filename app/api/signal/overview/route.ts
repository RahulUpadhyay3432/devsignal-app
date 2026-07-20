// POST /api/signal/overview — the dashboard "weekly read": deterministic metric
// cards + one AI commentary tying the signals together. Authed + rate-limited.
// The commentary is cached per user against a signature of the inputs, so repeat
// Home loads are free and it only regenerates when the accounts or delta change.

import { NextRequest, NextResponse } from "next/server";
import { loadMemory } from "@/lib/signal/memory";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { buildOverviewCards, generateOverviewCommentary } from "@/lib/signal/overview";
import { isAcademicOrInstitution } from "@/lib/signal/util";
import { HIDDEN_STATUSES } from "@/lib/signal/types";
import { withCache } from "@/lib/cache";
import { authedLlmLimiter, checkLimit } from "@/lib/ratelimit";

export const maxDuration = 30;

const TTL_OVERVIEW = 6 * 60 * 60 * 1_000; // 6h — regenerates sooner when the signature changes

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const limited = await checkLimit(authedLlmLimiter, userId);
  if (limited) return limited;

  try {
    const mem = await loadMemory(userId);
    const cards = buildOverviewCards(mem, new Date().toISOString());

    // No accounts yet: the cockpit shows the first-scan card, no commentary.
    if (cards.total === 0) return NextResponse.json({ cards, commentary: null });

    // Signature: regenerate only when the pipeline or delta actually moved.
    const open = Object.values(mem.accounts ?? {}).filter((a) => !HIDDEN_STATUSES.includes(a.status) && !a.invalid && !isAcademicOrInstitution(a.name)).sort((a, b) => b.score - a.score);
    const sig = `${mem.scanCount}:${cards.total}:${cards.newThisWeek}:${open[0]?.id ?? ""}:${mem.lastDelta?.snapshotAt ?? ""}`;
    // v2: tightened commentary prompt; bump invalidates the longer cached versions.
    const commentary = await withCache<string>(`overview:v2:${userId}:${sig}`, TTL_OVERVIEW, () =>
      generateOverviewCommentary(mem, cards),
    );

    return NextResponse.json({ cards, commentary: commentary || null });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not build the overview.";
    console.error("[signal/overview]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
