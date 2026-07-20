// POST /api/mcp/find-buyers — discover, verify, and fit-grade real buyer accounts for a
// product. Runs the discovery sources (repo engagers, competitor-OSS adopters, ICP-fit
// lookalikes, hiring), drops junk via the validator, and grades each survivor's fit on
// real need. Returns only verified companies, with their fit band + reasons. Bearer
// MCP_API_KEY. Heavier (discovery + grading), so capped.

import { NextRequest, NextResponse } from "next/server";
import { resolveMcpCaller, strArray, customerArray } from "@/lib/mcp-auth";
import { mcpLimiter, checkLimit } from "@/lib/ratelimit";
import { logAgentCall } from "@/lib/mcp/log";
import { deriveIcpProfileFromInputs } from "@/lib/companion/icp-profile";
import { discoverAll } from "@/lib/signal/sources";
import { qualifyAccounts } from "@/lib/companion/fit";
import type { ICP } from "@/lib/signal/types";

export const maxDuration = 120;

const GRADE_CAP = 20; // cap fit-grading cost per call

export async function POST(req: NextRequest): Promise<Response> {
  const caller = await resolveMcpCaller(req);
  if (caller instanceof NextResponse) return caller;
  const limited = await checkLimit(mcpLimiter, caller.userId ?? (req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "anonymous"));
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const repo = typeof body.repo === "string" ? body.repo.trim() : "";
  void logAgentCall(caller.userId, "find_buyers", repo || (typeof body.product === "string" ? body.product.slice(0, 80) : ""), "buyers");
  const product = typeof body.product === "string" ? body.product.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  if (!repo && !product && !description) {
    return NextResponse.json({ error: "Provide at least a repo (owner/name) or a product description." }, { status: 400 });
  }

  const keywords = strArray(body.keywords, 10);
  const competitorRepos = strArray(body.competitorRepos, 6);
  const customers = customerArray(body.customers, 8);

  const icp: ICP = {
    description: product || description || repo,
    keywords,
    repo: repo || undefined,
    competitorRepos: competitorRepos.length ? competitorRepos : undefined,
    updatedAt: new Date().toISOString(),
  };

  try {
    const profile = await deriveIcpProfileFromInputs({
      productName: product || repo.split("/").pop() || "",
      description, category: typeof body.category === "string" ? body.category : "",
      positioning: typeof body.positioning === "string" ? body.positioning : "",
      keywords, competitors: strArray(body.competitors, 8), customers,
    });

    const { accounts } = await discoverAll(icp, { customers, profile });
    if (!accounts.length) return NextResponse.json({ buyers: [], count: 0, note: "No buyers surfaced from public signals for these inputs." });

    // Fit-grade the top discovered accounts (bounded). qualifyAccounts caches per company.
    const verdicts = await qualifyAccounts(
      accounts.slice(0, GRADE_CAP).map((a) => ({ id: a.id, name: a.name, evidenceText: a.summary })),
      profile, process.env.SERPER_API_KEY, GRADE_CAP,
    );

    const buyers = accounts.slice(0, 40).map((a) => {
      const v = verdicts[a.id];
      return {
        name: a.name,
        tier: a.tier,                 // "warm" (engaged your repo) | "new" (outbound)
        source: a.source,
        fitBand: v?.band ?? null,     // strong | weak | none | null (ungraded past the cap)
        fitReasons: v?.reasons ?? [],
        signal: (a.evidence ?? []).slice(0, 2).map((e) => e.label).filter(Boolean).join(", ") || undefined,
      };
    });
    return NextResponse.json({ buyers, count: buyers.length });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Buyer discovery failed.";
    console.error("[mcp/find-buyers]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
