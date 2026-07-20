// POST /api/signal/focus
// "What's the one move this week?" — generate grounded recommendations over the
// user's EXISTING data (scored accounts + memory). No new data sources, no
// invented accounts (spec §5 / §9 Step 3).

import { NextRequest, NextResponse } from "next/server";
import { loadMemory } from "@/lib/signal/memory";
import { generateFocus } from "@/lib/signal/focus";
import { userIdFromRequest } from "@/lib/signal/auth-server";

export const maxDuration = 30;

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  try {
    const mem = await loadMemory(userId);
    const result = await generateFocus(mem);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not generate focus.";
    console.error("[signal/focus]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
