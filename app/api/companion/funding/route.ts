// POST /api/companion/funding — resolve funding series for a set of account names.
// Authed + rate-limited. Returns ONLY the companies whose series was genuinely found
// (the "Your read" rows fall back to the real signal for the rest). Never fabricates.

import { NextRequest, NextResponse } from "next/server";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { resolveFundingStages } from "@/lib/companion/funding";
import { authedLlmLimiter, checkLimit } from "@/lib/ratelimit";

export const maxDuration = 30;

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const limited = await checkLimit(authedLlmLimiter, userId);
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as { companies?: unknown };
  const companies = Array.isArray(body.companies) ? body.companies.map((c) => String(c)).filter(Boolean) : [];
  if (!companies.length) return NextResponse.json({ stages: {} });

  try {
    const stages = await resolveFundingStages(companies);
    return NextResponse.json({ stages });
  } catch (err) {
    console.error("[companion/funding]", err instanceof Error ? err.message : err);
    return NextResponse.json({ stages: {} }); // honest empty on failure
  }
}
