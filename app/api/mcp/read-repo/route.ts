// POST /api/mcp/read-repo — the grounded read of a repo: who's behind the stars (resolved
// companies), the category, the honest GTM diagnosis + first move. The "see what you're
// missing" wow, callable by any agent. Returns a trimmed, structured view (not the full
// dashboard payload). Bearer MCP_API_KEY. Heavier (full pipeline), so capped.

import { NextRequest, NextResponse } from "next/server";
import { resolveMcpCaller } from "@/lib/mcp-auth";
import { mcpLimiter, checkLimit } from "@/lib/ratelimit";
import { logAgentCall } from "@/lib/mcp/log";
import { runReadPipeline } from "@/lib/signal/rescan";

export const maxDuration = 120;

export async function POST(req: NextRequest): Promise<Response> {
  const caller = await resolveMcpCaller(req);
  if (caller instanceof NextResponse) return caller;
  const limited = await checkLimit(mcpLimiter, caller.userId ?? (req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "anonymous"));
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const repo = typeof body.repo === "string" ? body.repo.trim() : "";
  if (!repo) return NextResponse.json({ error: "repo (owner/name or a GitHub URL) is required." }, { status: 400 });
  void logAgentCall(caller.userId, "read_repo", repo, "repo");

  try {
    const r = await runReadPipeline(repo);
    return NextResponse.json({
      repo: r.repo,                                  // { fullName, displayName, category, language }
      diagnosis: r.diagnosis,                        // { headline, oneLiner, challenge }
      stats: r.stats,                                // { stars, forks, starsDelta30d, ... }
      companiesBehindStars: r.stargazers.companies.slice(0, 15), // [{ name, count, domain? }]
      stargazerCoverage: { resolved: r.stargazers.resolved, sampled: r.stargazers.sampled },
      mentionInsight: r.mentionInsight || null,
      firstMove: r.firstMove || null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Read failed.";
    console.error("[mcp/read-repo]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
