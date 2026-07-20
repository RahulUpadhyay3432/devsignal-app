// POST /api/mcp/conversion-likelihood — the moat tool. Given an account's signal shape
// (fit band + signals + conviction + your segment), returns how likely an account like
// this is to CONVERT, learned from real won/lost outcomes pooled anonymously across
// DevSignal customers. This is data no public source and no stateless agent session has.
//
// Honest by construction: always returns the sample size + what it matched on, and on
// thin data says so and falls back to a labelled heuristic. Never a fabricated rate.
// Pass the shape an agent already holds from qualify_fit + find_buyers. Bearer MCP_API_KEY.

import { NextRequest, NextResponse } from "next/server";
import { resolveMcpCaller, strArray } from "@/lib/mcp-auth";
import { mcpLimiter, checkLimit } from "@/lib/ratelimit";
import { logAgentCall } from "@/lib/mcp/log";
import { predictConversion } from "@/lib/signal/outcomes";

export const maxDuration = 20;

export async function POST(req: NextRequest): Promise<Response> {
  const caller = await resolveMcpCaller(req);
  if (caller instanceof NextResponse) return caller;
  const limited = await checkLimit(mcpLimiter, caller.userId ?? (req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "anonymous"));
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const fitBand = typeof body.fitBand === "string" ? body.fitBand : undefined;
  void logAgentCall(caller.userId, "conversion_likelihood", typeof body.segment === "string" ? body.segment.slice(0, 80) : "", "conversion");
  const segment = typeof body.segment === "string" ? body.segment : undefined;
  // "signals" = the facet kinds the account carries (engagement|hiring|competitor|trigger|fit).
  const facetKinds = strArray(body.signals, 8);
  const conviction = typeof body.conviction === "number" ? body.conviction : undefined;
  const convictionBucket = ["low", "mid", "high"].includes(String(body.convictionBucket))
    ? (body.convictionBucket as "low" | "mid" | "high")
    : undefined;

  if (!fitBand && !facetKinds.length && conviction === undefined && !convictionBucket) {
    return NextResponse.json({ error: "Provide at least fitBand or signals (the shape from qualify_fit / find_buyers)." }, { status: 400 });
  }

  try {
    const prediction = await predictConversion({ segment, fitBand, facetKinds, conviction, convictionBucket });
    return NextResponse.json(prediction);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Prediction failed.";
    console.error("[mcp/conversion-likelihood]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
