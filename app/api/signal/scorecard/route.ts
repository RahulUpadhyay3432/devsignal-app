// GET   /api/signal/scorecard — load the account's saved GTM scorecard summary
// PATCH /api/signal/scorecard — persist a scorecard summary onto the account
//
// Folds the public scorecard into the product (spec §9.1): the front-door scan
// auto-persists here on sign-in, and Home's GTM Health card reads it back. The
// summary is a grounded reduction of a real report — never fabricated server-side.

import { NextRequest, NextResponse } from "next/server";
import { loadMemory, mutateMemory } from "@/lib/signal/memory";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import type { ScorecardSummary, ScorecardSubScore } from "@/lib/signal/types";

export const maxDuration = 15;

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const mem = await loadMemory(userId);
  return NextResponse.json({ scorecard: mem.scorecard ?? null });
}

export async function PATCH(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const repo = typeof body.repo === "string" ? body.repo.trim() : "";
  const score = typeof body.score === "number" ? Math.round(body.score) : NaN;
  const grade = typeof body.grade === "string" ? body.grade.trim() : "";
  const headline = typeof body.headline === "string" ? body.headline.trim().slice(0, 400) : "";

  if (!repo || Number.isNaN(score) || !grade) {
    return NextResponse.json({ error: "repo, score and grade are required." }, { status: 400 });
  }

  const subScores: ScorecardSubScore[] = Array.isArray(body.subScores)
    ? body.subScores
        .filter((s): s is { label: string; score: number } =>
          !!s && typeof (s as { label?: unknown }).label === "string" && typeof (s as { score?: unknown }).score === "number")
        .map((s) => ({ label: s.label, score: Math.round(s.score) }))
        .slice(0, 8)
    : [];

  // Derive the biggest gap from the lowest sub-score (grounded — not invented).
  const lowest = [...subScores].sort((a, b) => a.score - b.score)[0];
  const biggestGap = typeof body.biggestGap === "string" && body.biggestGap.trim()
    ? body.biggestGap.trim()
    : (lowest?.label ?? "");

  const scorecard: ScorecardSummary = {
    repo,
    score: Math.max(0, Math.min(100, score)),
    grade,
    headline,
    subScores,
    biggestGap,
    reportId: typeof body.reportId === "string" ? body.reportId : undefined,
    updatedAt: new Date().toISOString(),
  };

  await mutateMemory(userId, (mem) => { mem.scorecard = scorecard; });

  return NextResponse.json({ scorecard });
}
