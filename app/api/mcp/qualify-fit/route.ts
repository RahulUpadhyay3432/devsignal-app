// POST /api/mcp/qualify-fit — does this ONE company actually NEED the product? Grades fit
// on real need (strong/weak/none) from free public evidence, judged against a fit
// definition derived from your product + customers. Returns cited reasons. The "is this a
// real buyer, with receipts" tool. Bearer MCP_API_KEY.

import { NextRequest, NextResponse } from "next/server";
import { resolveMcpCaller, strArray, customerArray } from "@/lib/mcp-auth";
import { mcpLimiter, checkLimit } from "@/lib/ratelimit";
import { logAgentCall } from "@/lib/mcp/log";
import { deriveIcpProfileFromInputs } from "@/lib/companion/icp-profile";
import { qualifyFit } from "@/lib/companion/fit";

export const maxDuration = 45;

export async function POST(req: NextRequest): Promise<Response> {
  const caller = await resolveMcpCaller(req);
  if (caller instanceof NextResponse) return caller;
  const limited = await checkLimit(mcpLimiter, caller.userId ?? (req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "anonymous"));
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const company = typeof body.company === "string" ? body.company.trim() : "";
  if (!company) return NextResponse.json({ error: "company is required." }, { status: 400 });
  void logAgentCall(caller.userId, "qualify_fit", company, "company");

  const product = typeof body.product === "string" ? body.product.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const category = typeof body.category === "string" ? body.category.trim() : "";
  const positioning = typeof body.positioning === "string" ? body.positioning.trim() : "";

  try {
    // Build a real fit definition from the caller's product (the same one the cockpit
    // derives from a user's read). Null is fine: qualifyFit degrades to a vaguer judgment.
    const profile = product || description || category || positioning
      ? await deriveIcpProfileFromInputs({
          productName: product || company,
          description, category, positioning,
          keywords: strArray(body.keywords, 10),
          competitors: strArray(body.competitors, 8),
          customers: customerArray(body.customers, 8),
        })
      : null;

    const verdict = await qualifyFit({ name: company, ownProfile: profile, serperKey: process.env.SERPER_API_KEY });
    return NextResponse.json({ company, ...verdict, fitDefinition: profile?.whoFor ?? null });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Fit qualification failed.";
    console.error("[mcp/qualify-fit]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
