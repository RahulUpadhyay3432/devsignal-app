// POST /api/companion/account/analyst — the AI "analyst take" for ONE account.
// Authed + rate-limited. Loads the account, retrieves real case studies, resolves
// the target's own stage + a recent public note, and runs ONE LLM call to produce a
// stage-aware take + a visible, cited precedent. The deterministic deep-dive read
// (GET /api/companion/account) stays the instant base; this loads in progressively.

import { NextRequest, NextResponse } from "next/server";
import { loadMemory } from "@/lib/signal/memory";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { resolveUserTool, buildAccountSignal } from "@/lib/companion/accounts";
import { generateAnalystTake } from "@/lib/companion/analyst";
import { detectSignal } from "@/lib/companion/signal";
import { generateTalkingPoints } from "@/lib/companion/talking-points";
import { enrichPerson } from "@/lib/companion/contacts";
import { pickWarmestHuman } from "@/lib/companion/deepdive";
import { retrieveCaseStudies, precedentMotions } from "@/lib/knowledge/retrieve";
import { resolveCompanyFunding } from "@/lib/companion/funding";
import { isScrapeableName } from "@/lib/signal/triggers";
import { formatFunding } from "@/lib/signal/context-format";
import { authedLlmLimiter, checkLimit } from "@/lib/ratelimit";

export const maxDuration = 45;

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
    const userStage = formatFunding(mem.funding); // "" when none
    const signal = buildAccountSignal(account);
    const situation = `${account.name} ${(account.matchedKeywords ?? []).join(" ")} ${userTool}`;
    const challenge = mem.baseline?.readResult.diagnosis.challenge;
    const serperKey = process.env.SERPER_API_KEY || undefined;

    // Real case studies + the target's own stage + a VERIFIED recent signal (dated,
    // linked, recency-honest via detectSignal) + the warmest human's contact, in
    // parallel. Contact is deterministic (no LLM) so it is returned even if the take fails.
    // Only web-detect a signal for a DISTINCTIVE name. Academic / short / initialism
    // names (Gatech, LFW) collide and would inject a false "they raised / launched"
    // note, the exact mechanism behind the fabricated Gatech narrative.
    const scrapeable = isScrapeableName(account.name);
    const human = pickWarmestHuman(account.evidence ?? []);
    const [cases, theirFunding, detected, contact] = await Promise.all([
      retrieveCaseStudies(situation, { k: 3, challenge, motion: precedentMotions(account.evidence) }).catch(() => []),
      resolveCompanyFunding(account.name).catch(() => ({} as { series?: string; when?: string })),
      scrapeable ? detectSignal(account.name, userTool, serperKey).catch(() => null) : Promise.resolve(null),
      human ? enrichPerson({ handle: human.handle, name: human.name, company: account.name }).catch(() => null) : Promise.resolve(null),
    ]);
    const theirStage = [theirFunding.series, theirFunding.when ? `funded ${theirFunding.when}` : ""]
      .filter(Boolean).join(", ");
    // detectSignal is recency-honest: it only emits temporal language when a verifiable
    // date is present, and returns found=false rather than surface stale/evergreen noise.
    const recentActivity = detected?.found ? detected.signal : "";
    const activityDate = detected?.found ? detected.date : "";

    // The stage-aware take + the quick talking-point angles, in parallel (both
    // grounded in the same real signal). Talking points degrade to [] independently.
    const [result, talkingPoints] = await Promise.all([
      generateAnalystTake({ userTool, userStage, company: account.name, signal, theirStage, recentActivity, activityDate, cases }),
      generateTalkingPoints(userTool, account.name, signal),
    ]);

    return NextResponse.json({
      points: result.points,
      precedent: result.precedent,
      summary: result.summary,
      watchOuts: result.watchOuts,
      theirStage: theirStage || null,
      // The verified, dated, linked recent signal the take is grounded in (or null).
      recentSignal: detected?.found
        ? { signal: detected.signal, date: detected.date || null, sourceUrl: detected.sourceUrl || null, type: detected.signalType || null }
        : null,
      contact,
      talkingPoints,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not build the analyst take.";
    console.error("[companion/account/analyst]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
