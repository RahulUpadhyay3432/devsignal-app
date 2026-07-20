// POST /api/companion — v1 companion engine.
// Body: { userTool, company, signal }. Returns one CompanionResult (the strategy card,
// or an honest "no precedent fits"). One LLM call, no scan, no agents.

import { NextRequest } from "next/server";
import { generateCard } from "@/lib/companion/engine";
import { publicSseLimiter, checkLimit } from "@/lib/ratelimit";

export const maxDuration = 30;

export async function POST(req: NextRequest): Promise<Response> {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "anonymous";
  const limited = await checkLimit(publicSseLimiter, ip);
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as {
    userTool?: unknown;
    company?: unknown;
    signal?: unknown;
  };

  const userTool = String(body.userTool ?? "").trim();
  const company = String(body.company ?? "").trim();
  const signal = String(body.signal ?? "").trim();

  if (!userTool || !company || !signal) {
    return Response.json(
      { matched: false, precedentCompany: "", card: null, note: "Enter your tool, a target company, and a one-line signal." },
      { status: 400 }
    );
  }

  const result = await generateCard(userTool, company, signal);
  return Response.json(result);
}
