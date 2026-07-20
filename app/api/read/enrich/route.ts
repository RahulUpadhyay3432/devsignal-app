// POST /api/read/enrich — competitor co-mention enrichment.
// Called client-side when the user adds competitor names to the read.
// Searches for co-mentions, paraphrases them, returns updated mentions +
// a new mentionInsight. No SSE — simple JSON response.

import { NextRequest } from "next/server";
import { searchCompetitorMentions } from "@/lib/read/enrich";

export const maxDuration = 30;

export async function POST(req: NextRequest): Promise<Response> {
  const body = await req.json().catch(() => ({})) as {
    displayName?: string;
    competitors?: unknown;
  };

  const displayName = String(body.displayName ?? "").trim();
  const competitors = (Array.isArray(body.competitors) ? body.competitors : [])
    .map(String)
    .filter(Boolean)
    .slice(0, 3);

  if (!displayName || !competitors.length) {
    return Response.json({ mentions: [], mentionInsight: "Missing input." }, { status: 400 });
  }

  const serperKey = process.env.SERPER_API_KEY;
  if (!serperKey) {
    return Response.json({
      mentions: [],
      mentionInsight: "Competitor search isn't available — no search key configured.",
    });
  }

  const result = await searchCompetitorMentions(displayName, competitors, serperKey);
  return Response.json(result);
}
