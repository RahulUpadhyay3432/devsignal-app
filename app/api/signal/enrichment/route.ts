// GET  /api/signal/enrichment — load saved enrichment context for the user
// PATCH /api/signal/enrichment — save enrichment context to user memory
// Enrichment is always optional. Nothing breaks when it's absent.

import { NextRequest, NextResponse } from "next/server";
import { loadMemory, mutateMemory } from "@/lib/signal/memory";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import type { EnrichmentContext } from "@/lib/signal/types";

export const maxDuration = 15;

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const mem = await loadMemory(userId);
  return NextResponse.json({ enrichment: mem.enrichment ?? null });
}

export async function PATCH(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  let body: { gtmProcess?: unknown; positioning?: unknown; pastedContext?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const gtmProcess = typeof body.gtmProcess === "string" ? body.gtmProcess.trim().slice(0, 2000) : "";
  const positioning = typeof body.positioning === "string" ? body.positioning.trim().slice(0, 2000) : "";
  const pastedContext = typeof body.pastedContext === "string" ? body.pastedContext.trim().slice(0, 8000) : "";

  if (!gtmProcess && !positioning && !pastedContext) {
    return NextResponse.json({ error: "At least one enrichment field is required." }, { status: 400 });
  }

  const enrichment: EnrichmentContext = {
    gtmProcess,
    positioning,
    pastedContext,
    updatedAt: new Date().toISOString(),
  };
  await mutateMemory(userId, (mem) => { mem.enrichment = enrichment; });

  return NextResponse.json({ enrichment });
}
