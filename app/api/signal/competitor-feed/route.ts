// GET /api/signal/competitor-feed
// Read-only feed for the Competitor signals tab. Authed, NO LLM. Three real sources:
//   - adopters: the accounts adopting a competitor's OSS (the ":competitor" evidence
//     already in the store), surfaced via the existing compound feed.
//   - competitorThreads + categoryThreads: live community LISTENING (deterministic,
//     cached) for conversations where a competitor is named or your space is discussed.
// Real-or-absent throughout: no competitors/keywords -> empty sections, never faked.

import { NextRequest, NextResponse } from "next/server";
import { loadMemory } from "@/lib/signal/memory";
import { buildCompoundFeed } from "@/lib/signal/feed";
import { gatherCommunitySignals, competitorRepoToName, normaliseUrl, type CommunityThread } from "@/lib/signal/community-listen";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import type { SocialMention } from "@/lib/signal/types";

export const maxDuration = 30;

const THREAD_CAP = 12; // a touch above the live gather's 8 so merged social still surfaces

// Fold the worker-ingested social mentions (Twitter / Reddit) into a thread list of the
// same kind, deduped against the live Serper/HN gather, newest-first, capped. They are
// already CommunityThread-shaped (a pointer: real title + permalink + date), so the
// existing ThreadRow renders them with a source badge and zero new component.
function mergeSocial(threads: CommunityThread[], social: SocialMention[], kind: "competitor" | "category"): CommunityThread[] {
  const seen = new Set(threads.map((t) => normaliseUrl(t.url)));
  const extra: CommunityThread[] = [];
  for (const s of social) {
    if (s.kind !== kind) continue;
    const k = normaliseUrl(s.url);
    if (seen.has(k)) continue;
    seen.add(k);
    extra.push({ kind: s.kind, title: s.title, source: s.source, url: s.url, at: s.at, competitor: s.competitor });
  }
  return [...threads, ...extra]
    .sort((a, b) => (a.at ? Date.parse(a.at) || 0 : 0) > (b.at ? Date.parse(b.at) || 0 : 0) ? -1 : 1)
    .slice(0, THREAD_CAP);
}

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  try {
    const mem = await loadMemory(userId);
    const feed = buildCompoundFeed(mem);
    const adopters = feed.rows.filter((r) => r.hasCompetitor); // companies on a competitor's OSS

    const repos = mem.icp?.competitorRepos ?? [];
    const competitors = repos.map((repo) => ({ repo, name: competitorRepoToName(repo) }));
    const displayName = mem.baseline?.readResult?.repo?.displayName?.trim() || feed.repoName;
    const keywords = mem.icp?.keywords ?? [];
    const category = mem.baseline?.readResult?.repo?.category;
    // The problem/solution vocabulary (painPoints + useCases) so we also find discussions
    // about the problem the product solves, not only threads that name a competitor/brand.
    const prof = mem.icpProfile;
    const problemPhrases = [...(prof?.painPoints ?? []), ...(prof?.useCases ?? [])];

    const { competitorThreads, categoryThreads, problemThreads } = await gatherCommunitySignals({
      displayName,
      keywords,
      competitors: competitors.map((c) => c.name),
      category,
      problemPhrases,
    });

    // Fold in the Twitter / Reddit mentions the agent-reach worker ingested.
    const social = mem.social ?? [];
    const mergedCompetitor = mergeSocial(competitorThreads, social, "competitor");
    const mergedCategory = mergeSocial(categoryThreads, social, "category");
    const socialCount = social.filter((s) => mergedCompetitor.some((t) => t.url === s.url) || mergedCategory.some((t) => t.url === s.url)).length;

    return NextResponse.json({
      repoName: feed.repoName,
      competitors,
      adopters,
      competitorThreads: mergedCompetitor,
      categoryThreads: mergedCategory,
      problemThreads,
      socialCount,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not load competitor signals.";
    console.error("[signal/competitor-feed]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
