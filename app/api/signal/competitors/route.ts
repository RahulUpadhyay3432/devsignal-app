// PATCH /api/signal/competitors — manage the competitors DevSignal tracks.
// Updates mem.icp.competitorRepos so the Competitor signals tab is self-sufficient
// (add/remove a competitor without re-running intake). An "owner/repo" entry powers
// BOTH the competitor-OSS adopter scan and the conversation listening; a bare name
// powers the listening only. Authed, NO LLM. Returns the updated list.

import { NextRequest, NextResponse } from "next/server";
import { mutateMemory } from "@/lib/signal/memory";
import { competitorRepoToName } from "@/lib/signal/community-listen";
import { userIdFromRequest } from "@/lib/signal/auth-server";

export const maxDuration = 15;

// Accept "owner/repo", a github URL, or a bare name. Strip a github URL to owner/repo.
function normaliseEntry(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  const m = s.match(/github\.com\/([^/\s]+\/[^/\s?#]+)/i);
  if (m) return m[1].replace(/\.git$/i, "");
  return s.slice(0, 80);
}

export async function PATCH(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  let body: { competitorRepos?: unknown; add?: unknown; remove?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid body." }, { status: 400 }); }

  const competitors = await mutateMemory(userId, (mem) => {
    if (!mem.icp) {
      const desc = mem.baseline?.readResult?.repo?.displayName?.trim() || "";
      mem.icp = { description: desc, keywords: [], updatedAt: new Date().toISOString() };
    }
    let list = (mem.icp.competitorRepos ?? []).slice();

    if (Array.isArray(body.competitorRepos)) {
      list = body.competitorRepos.map((r) => normaliseEntry(String(r))).filter(Boolean);
    }
    if (typeof body.add === "string") {
      const entry = normaliseEntry(body.add);
      if (entry) list.push(entry);
    }
    if (typeof body.remove === "string") {
      const rm = normaliseEntry(body.remove).toLowerCase();
      list = list.filter((r) => r.toLowerCase() !== rm);
    }

    const deduped = Array.from(new Set(list.map((r) => r.trim()).filter(Boolean))).slice(0, 8);
    mem.icp.competitorRepos = deduped.length ? deduped : undefined;
    mem.icp.updatedAt = new Date().toISOString();
    return deduped;
  });

  return NextResponse.json({ competitors: competitors.map((repo) => ({ repo, name: competitorRepoToName(repo) })) });
}
