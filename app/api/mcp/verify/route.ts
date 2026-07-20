// POST /api/mcp/verify — the crown-jewel tool: filter an agent's scraped company list
// down to real, fitting B2B prospects. Drops universities, OSS projects, people, generic
// words, and (when requireFit) wrong-market companies. Each verdict carries a reason.
// This is "be right, with receipts" as a callable tool: an agent that scraped 200 names
// calls this so it never tells you "Georgia Tech is a hot prospect". Bearer MCP_API_KEY.

import { NextRequest, NextResponse } from "next/server";
import { resolveMcpCaller, strArray } from "@/lib/mcp-auth";
import { mcpLimiter, checkLimit } from "@/lib/ratelimit";
import { logAgentCall } from "@/lib/mcp/log";
import { judgeCompanies } from "@/lib/companion/validate";

export const maxDuration = 30;

export async function POST(req: NextRequest): Promise<Response> {
  const caller = await resolveMcpCaller(req);
  if (caller instanceof NextResponse) return caller;
  const limited = await checkLimit(mcpLimiter, caller.userId ?? (req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "anonymous"));
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const companies = strArray(body.companies, 40);
  if (!companies.length) return NextResponse.json({ error: "companies[] (1-40 names) is required." }, { status: 400 });
  void logAgentCall(caller.userId, "verify", companies.slice(0, 10).join(", "), "list");

  const product = typeof body.product === "string" ? body.product.slice(0, 400) : "";
  const icp = typeof body.icp === "string" ? body.icp.slice(0, 600) : "";
  const requireFit = !!body.requireFit;

  try {
    const results = await judgeCompanies(companies.map((name) => ({ name })), { userTool: product, icp, requireFit });
    const valid = results.filter((r) => r.status === "valid").length;
    return NextResponse.json({ results, summary: { total: results.length, valid, invalid: results.length - valid } });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Verification failed.";
    console.error("[mcp/verify]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
