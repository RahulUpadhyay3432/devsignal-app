// POST /api/signal/positioning — how to position the user's tool against a named
// competitor. Authed + rate-limited. Grounded in the user's own tool + stage +
// playbook; returns up to 3 angles (honest, no fabricated competitor claims).

import { NextRequest, NextResponse } from "next/server";
import { loadMemory } from "@/lib/signal/memory";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { resolveUserTool } from "@/lib/companion/accounts";
import { generatePositioning } from "@/lib/companion/positioning";
import { formatPlaybook, formatFunding, formatSitePositioning } from "@/lib/signal/context-format";
import { authedLlmLimiter, checkLimit } from "@/lib/ratelimit";

export const maxDuration = 30;

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const limited = await checkLimit(authedLlmLimiter, userId);
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as { competitor?: unknown };
  const competitor = String(body.competitor ?? "").trim();
  if (!competitor) return NextResponse.json({ error: "Missing competitor." }, { status: 400 });

  try {
    const mem = await loadMemory(userId);
    const userTool = resolveUserTool(mem);
    const context = [formatFunding(mem.funding), formatPlaybook(mem.playbook), formatSitePositioning(mem.sitePositioning)].filter(Boolean).join("\n");
    const angles = await generatePositioning(userTool, competitor, context);
    return NextResponse.json({ angles });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not build the positioning.";
    console.error("[signal/positioning]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
