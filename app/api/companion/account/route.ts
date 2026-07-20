// POST /api/companion/account — the deep card for ONE scanned account.
// Authed. Builds the real signal from the account's scan evidence, then runs the
// existing companion engine (generateCard). Computed only when a row is clicked.
//
// GET /api/companion/account?id=... — the raw stored account by id. Authed, no
// LLM, no rate-limit cost. Powers the deep-dive screen (THE READ + cross-related
// signals + the move are all derived from this account's real evidence).

import { NextRequest, NextResponse } from "next/server";
import { loadMemory } from "@/lib/signal/memory";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { generateCard } from "@/lib/companion/engine";
import { buildAccountSignal, resolveUserTool, pickFunnelAccounts } from "@/lib/companion/accounts";
import { predictForAccount, segmentOf } from "@/lib/signal/outcomes";
import { retrieveCaseStudies, caseContextLine, precedentMotions } from "@/lib/knowledge/retrieve";
import { buildSignalStack } from "@/lib/signal/compound";
import { authedLlmLimiter, checkLimit } from "@/lib/ratelimit";

export const maxDuration = 45;

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const id = (req.nextUrl.searchParams.get("id") ?? "").trim();
  if (!id) return NextResponse.json({ error: "Missing account id." }, { status: 400 });

  try {
    const mem = await loadMemory(userId);
    const a = mem.accounts?.[id];
    if (!a) return NextResponse.json({ error: "Account not found." }, { status: 404 });

    // The "IN YOUR READ" sibling list — the same accounts "Your read" shows, picked
    // deterministically (no LLM) so opening the deep-dive costs nothing extra.
    const siblings = pickFunnelAccounts(mem).map((s) => ({ id: s.id, name: s.name }));

    // Conversion likelihood from the cross-customer outcome pool (Phase 2). Best-effort:
    // degrades to a labelled heuristic when data is thin, null if it errors.
    const conversion = await predictForAccount(a, segmentOf(mem)).catch(() => null);

    // An always-present, PER-ACCOUNT case study so the read teaches from a play that
    // worked in a similar situation. Deterministic tag-overlap (the `deterministic`
    // flag skips the embedding round-trip so this GET stays no-LLM + network-free);
    // the situation is THIS account's name + keywords + fit reasons + the founder's
    // tool, scored with a boost for the founder's challenge. The async analyst take may
    // UPGRADE it to an LLM buyer-pain pick; null only when nothing matches (self-hides).
    const challenge = mem.baseline?.readResult.diagnosis.challenge;
    const situation = `${a.name} ${(a.matchedKeywords ?? []).join(" ")} ${(a.fitReasons ?? []).join(" ")} ${resolveUserTool(mem)}`.trim();
    const [topCase] = await retrieveCaseStudies(situation, { k: 1, challenge, deterministic: true, motion: precedentMotions(a.evidence) }).catch(() => []);
    const caseStudy = topCase
      ? { company: topCase.company, space: topCase.space, mechanic: topCase.play, outcome: topCase.outcome, sourceUrl: topCase.sourceUrl, context: caseContextLine(topCase) }
      : null;

    // Deterministic score breakdown: the real facet stack behind the why-now score
    // (each with its strength + date + weight) + the conviction + a plain "why now".
    // No LLM, honest by construction; the deep-dive renders it as "why this score".
    const stack = buildSignalStack(a);

    // Only the real fields the deep-dive needs — nothing synthesised here.
    return NextResponse.json({
      account: {
        id: a.id,
        name: a.name,
        url: a.url ?? null,
        tier: a.tier,
        score: a.score,
        status: a.status,
        matchedKeywords: a.matchedKeywords ?? [],
        evidence: a.evidence ?? [],
        fitBand: a.fitBand ?? null,
        fitReasons: a.fitReasons ?? [],
        fitScore: a.fitScore ?? null,
        fitDimensions: a.fitDimensions ?? [],
        signalScore: a.signalScore ?? a.score ?? null,
        lookalikeOf: a.lookalikeOf ?? null,
      },
      siblings,
      // Confirmed buyer contact enriched by the worker via LinkedIn (name+company
      // matched). null when none — the deep-dive then shows only the GitHub handle.
      buyerContact: mem.contacts?.[id] ?? null,
      conversion,
      caseStudy,
      signalStack: { facets: stack.facets, conviction: stack.conviction, whyNow: stack.whyNow },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not load the account.";
    console.error("[companion/account GET]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const limited = await checkLimit(authedLlmLimiter, userId);
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as { id?: unknown };
  const id = String(body.id ?? "").trim();
  if (!id) return NextResponse.json({ error: "Missing account id." }, { status: 400 });

  try {
    const mem = await loadMemory(userId);
    const account = mem.accounts?.[id];
    if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });

    const userTool = resolveUserTool(mem);
    const signal = buildAccountSignal(account);
    const result = await generateCard(userTool, account.name, signal);

    return NextResponse.json({ ...result, signal });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not build the card.";
    console.error("[companion/account]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
