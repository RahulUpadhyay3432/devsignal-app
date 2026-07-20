// POST /api/signal/compare
// Fetches public GitHub stats for the user's repo + 1-3 competitor repos and
// returns the gap analysis. No LLM, no new data sources — same GitHub API
// infrastructure as the signal scanner, unbiased by construction.

import { NextRequest, NextResponse } from "next/server";
import { loadMemory } from "@/lib/signal/memory";
import { runCompare } from "@/lib/signal/compare";
import { userIdFromRequest } from "@/lib/signal/auth-server";

export const maxDuration = 30;

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  let body: { competitors?: unknown[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const competitors = (body.competitors ?? []).map(String).map((s) => s.trim()).filter(Boolean).slice(0, 3);
  if (competitors.length === 0) {
    return NextResponse.json({ error: "Add at least one competitor repo (e.g. supabase/supabase)." }, { status: 400 });
  }

  try {
    const mem = await loadMemory(userId);
    const yourRepo = mem.icp?.repo ?? null;
    const result = await runCompare(yourRepo, competitors);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Compare failed.";
    console.error("[signal/compare]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
