// POST /api/mcp/detect-signal — the anti-hallucination tool. Returns the ONE real, dated,
// source-linked timing signal for a company (funding > hiring > launch > engineering), or
// an honest "found: false" with a reason. Never invents a date or a "just raised". Bearer
// MCP_API_KEY.

import { NextRequest, NextResponse } from "next/server";
import { resolveMcpCaller } from "@/lib/mcp-auth";
import { mcpLimiter, checkLimit } from "@/lib/ratelimit";
import { logAgentCall } from "@/lib/mcp/log";
import { detectSignal } from "@/lib/companion/signal";

export const maxDuration = 30;

export async function POST(req: NextRequest): Promise<Response> {
  const caller = await resolveMcpCaller(req);
  if (caller instanceof NextResponse) return caller;
  const limited = await checkLimit(mcpLimiter, caller.userId ?? (req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "anonymous"));
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const company = typeof body.company === "string" ? body.company.trim() : "";
  if (!company) return NextResponse.json({ error: "company is required." }, { status: 400 });
  void logAgentCall(caller.userId, "detect_signal", company, "company");
  const product = typeof body.product === "string" ? body.product.trim() : "";

  try {
    const signal = await detectSignal(company, product, process.env.SERPER_API_KEY);
    return NextResponse.json({ company, ...signal });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Signal detection failed.";
    console.error("[mcp/detect-signal]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
