// GET /api/signal/home
// The cockpit's one read: warm accounts, the real continuity digest, GTM health
// — over existing memory only. Never triggers a scan; a return session lands
// instantly on the last known state (spec §5 / §9.1).

import { NextRequest, NextResponse } from "next/server";
import { loadMemory } from "@/lib/signal/memory";
import { buildHomeSummary } from "@/lib/signal/home";
import { userIdFromRequest } from "@/lib/signal/auth-server";

export const maxDuration = 15;

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  try {
    const mem = await loadMemory(userId);
    return NextResponse.json(buildHomeSummary(mem));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not load home.";
    console.error("[signal/home]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
