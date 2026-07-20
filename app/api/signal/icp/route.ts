// GET /api/signal/icp
// Return the user's saved ICP (repo + keywords + description) so the workspace
// pre-fills it on login and never re-asks (spec §4: setup once, remembered).

import { NextRequest, NextResponse } from "next/server";
import { loadMemory } from "@/lib/signal/memory";
import { userIdFromRequest } from "@/lib/signal/auth-server";

export const maxDuration = 10;

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  try {
    const mem = await loadMemory(userId);
    return NextResponse.json({ icp: mem.icp });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load ICP.";
    console.error("[signal/icp]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
