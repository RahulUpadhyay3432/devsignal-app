// GET /api/signal/feed
// Read-only account-CENTRIC feed over the signals already in the store. Authed, NO
// LLM, no new collection: it groups the user's stored evidence into one compound
// row per account (buildCompoundFeed) + keeps baseline mentions as community rows.
// Powers the Signals screen.

import { NextRequest, NextResponse } from "next/server";
import { loadMemory } from "@/lib/signal/memory";
import { buildCompoundFeed } from "@/lib/signal/feed";
import { userIdFromRequest } from "@/lib/signal/auth-server";

export const maxDuration = 15;

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  try {
    const mem = await loadMemory(userId);
    return NextResponse.json({ ...buildCompoundFeed(mem), lastScanAt: mem.lastScanAt ?? null });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not load your signals.";
    console.error("[signal/feed]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
