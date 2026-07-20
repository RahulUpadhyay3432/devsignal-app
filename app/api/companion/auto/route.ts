// POST /api/companion/auto — companion engine, auto signal detection.
// Body: { userTool, company }. Finds one real, recent, specific signal about the company
// via web search, then runs the existing card generator on it. Honest no-signal path:
// if nothing real qualifies, returns no card. Never invents a signal.

import { NextRequest } from "next/server";
import { detectSignal } from "@/lib/companion/signal";
import { generateCard } from "@/lib/companion/engine";
import { publicSseLimiter, checkLimit } from "@/lib/ratelimit";

export const maxDuration = 45; // search + 2 LLM calls

export async function POST(req: NextRequest): Promise<Response> {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "anonymous";
  const limited = await checkLimit(publicSseLimiter, ip);
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as {
    userTool?: unknown;
    company?: unknown;
  };

  const userTool = String(body.userTool ?? "").trim();
  const company = String(body.company ?? "").trim();

  if (!userTool || !company) {
    return Response.json(
      { matched: false, precedentCompany: "", card: null, note: "Enter your tool and a target company.", detectedSignal: null },
      { status: 400 }
    );
  }

  const sig = await detectSignal(company, userTool, process.env.SERPER_API_KEY);

  if (!sig.found) {
    return Response.json({ matched: false, precedentCompany: "", card: null, note: sig.note, detectedSignal: null });
  }

  const result = await generateCard(userTool, company, sig.signal);

  return Response.json({
    ...result,
    detectedSignal: {
      signal: sig.signal,
      sourceUrl: sig.sourceUrl,
      signalType: sig.signalType,
      date: sig.date,
    },
  });
}
