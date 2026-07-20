// POST /api/companion/accounts — the companion funnel light pass.
// Authed. Reads the scan's warm accounts from memory and returns, for each, a
// one-line read + a single headline move (one batched LLM call). No deep cards here.
//
// GET /api/companion/accounts — the deterministic funnel list for the Accounts
// table. Authed, NO LLM, no rate-limit cost. Returns the real fields the table
// renders (the read/move text are not needed here, so no LLM call).

import { NextRequest, NextResponse } from "next/server";
import { loadMemory } from "@/lib/signal/memory";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { pickFunnelAccounts, pickOutbound, resolveUserTool, generateAccountReads, buildPipeline, learningNote } from "@/lib/companion/accounts";
import { buildSignalStack } from "@/lib/signal/compound";
import { tierFor } from "@/lib/signal/scoring";
import { reachOutWindow } from "@/lib/companion/deepdive";
import { retrieveCaseStudies, caseContextLine } from "@/lib/knowledge/retrieve";
import type { SignalMemory, StoredAccount } from "@/lib/signal/types";

// One relevant, real precedent for the founder's own situation, to teach the Accounts
// view from the corpus. Deterministic (tag overlap, no embedding call) so the fast GET
// stays network-free. Returns null when nothing genuinely matches (never invented).
async function situationCaseInsight(mem: SignalMemory): Promise<{
  company: string; space: string; challenge: string; play: string; outcome: string; context: string; sourceUrl: string;
} | null> {
  const challenge = mem.baseline?.readResult.diagnosis.challenge;
  const category = mem.baseline?.readResult.repo.category ?? "";
  const situation = `${resolveUserTool(mem)} ${category} ${challenge ?? ""}`.trim();
  if (!situation) return null;
  const [top] = await retrieveCaseStudies(situation, { k: 1, challenge, deterministic: true }).catch(() => []);
  if (!top) return null;
  return {
    company: top.company, space: top.space, challenge: top.challenge,
    play: top.play, outcome: top.outcome, context: caseContextLine(top), sourceUrl: top.sourceUrl,
  };
}

// Inbound funnel + outbound (deduped). Returns the accounts + the set of OUTBOUND ids
// so the home can split inbound vs outbound.
const TIER_RANK: Record<string, number> = { act: 0, heating: 1, watch: 2 };
function funnelPlusOutbound(mem: SignalMemory): { accounts: StoredAccount[]; outboundIds: Set<string> } {
  const funnel = pickFunnelAccounts(mem);
  const funnelIds = new Set(funnel.map((a) => a.id));
  const outbound = pickOutbound(mem).filter((o) => !funnelIds.has(o.id));
  const outboundIds = new Set(outbound.map((a) => a.id));
  // Surface the few that matter FIRST: rank by the fit-aware tier (Act now > Heating up >
  // Watch), then by why-now within a tier. So a strong-fit signal leads and a no-fit fork
  // (correctly Watch) falls below, instead of leading just because its raw engagement is
  // high. Keeps the honest funnel selection, only orders it truthfully. This also fixes
  // the home's "X is the one to act on today" (it names reads[0]).
  const rankOf = (a: StoredAccount) =>
    TIER_RANK[tierFor({ signalScore: a.signalScore ?? a.score, fitScore: a.fitScore, fitBand: a.fitBand })];
  const accounts = [...funnel, ...outbound].sort((a, b) => rankOf(a) - rankOf(b) || (b.score - a.score));
  return { accounts, outboundIds };
}
import { authedLlmLimiter, checkLimit } from "@/lib/ratelimit";

export const maxDuration = 30;

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  try {
    const mem = await loadMemory(userId);
    const { accounts: accts, outboundIds } = funnelPlusOutbound(mem);
    const accounts = accts.map((a) => ({
      id: a.id,
      name: a.name,
      url: a.url ?? null,
      score: a.score,
      tier: a.tier,
      prevScore: a.prevScore ?? null,    // null = never re-scored yet -> "new"
      firstSeenAt: a.firstSeenAt,         // drives the "Tracked since" column
      matchedKeywords: a.matchedKeywords ?? [],
      evidence: (a.evidence ?? []).slice(0, 12),
      outbound: outboundIds.has(a.id),
      fitBand: a.fitBand ?? null,
      fitReasons: a.fitReasons ?? [],
      fitScore: a.fitScore ?? null,
      fitDimensions: a.fitDimensions ?? [],
      signalScore: a.signalScore ?? null,
    }));
    const caseInsight = await situationCaseInsight(mem);
    return NextResponse.json({ accounts, caseInsight });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not load your accounts.";
    console.error("[companion/accounts GET]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const limited = await checkLimit(authedLlmLimiter, userId);
  if (limited) return limited;

  try {
    const mem = await loadMemory(userId);
    const { accounts, outboundIds } = funnelPlusOutbound(mem);
    const learning = learningNote(mem);

    if (!accounts.length) {
      return NextResponse.json({
        reads: [], hasScan: mem.scanCount > 0, userTool: resolveUserTool(mem),
        pipeline: buildPipeline(mem, 0), learning, icpProfile: mem.icpProfile ?? null,
      });
    }

    const userTool = resolveUserTool(mem);
    const reads = await generateAccountReads(accounts, userTool);
    // Enrich each read with its compound facet chips (engagement / hiring /
    // competitor / trigger) so the "Your read" cards carry the same depth as Signals.
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const enriched = reads.map((r) => {
      const acc = byId.get(r.id);
      const facets = acc ? buildSignalStack(acc).facets.map((f) => ({ kind: f.kind, label: f.label })) : [];
      const reach = acc ? reachOutWindow(acc) : null; // freshness + reach-out window (deterministic)
      return { ...r, facets, reach, outbound: outboundIds.has(r.id), lookalikeOf: acc?.lookalikeOf ?? mem.lookalikeMap?.[r.id] ?? null, fitBand: acc?.fitBand ?? null, fitReasons: acc?.fitReasons ?? [], fitScore: acc?.fitScore ?? null, fitDimensions: acc?.fitDimensions ?? [], signalScore: acc?.signalScore ?? acc?.score ?? null };
    });
    return NextResponse.json({
      reads: enriched, hasScan: mem.scanCount > 0, userTool,
      pipeline: buildPipeline(mem, reads.length), learning,
      icpProfile: mem.icpProfile ?? null, customers: mem.customers ?? [],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not read your accounts.";
    console.error("[companion/accounts]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
