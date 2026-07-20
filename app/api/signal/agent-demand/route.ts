// GET /api/signal/agent-demand — the rollup of what AI agents researched through this
// user's MCP tools (the honest Agent-demand surface). Authed, read-only. Empty until an
// agent actually calls the tools with a key that belongs to this user.

import { NextRequest, NextResponse } from "next/server";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { getAgentDemand } from "@/lib/mcp/log";

export const maxDuration = 15;

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  return NextResponse.json(await getAgentDemand(userId));
}
