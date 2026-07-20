// POST /api/signal/agent/plan — classify a natural-language request into ONE grounded
// job template + params, returning the PLAN for the user to confirm before it runs.
// Classification and execution are separate calls: this never runs a job or produces a
// result, it only proposes a plan (plan-before-run). Cheap classify tier; honest null when
// unsure so the UI offers explicit job chips.

import { NextRequest, NextResponse } from "next/server";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { loadMemory } from "@/lib/signal/memory";
import { authedLlmLimiter, checkLimit } from "@/lib/ratelimit";
import { planJob } from "@/lib/signal/plan-job";
import { getTemplate } from "@/lib/signal/orchestrate";

export const maxDuration = 20;

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const limited = await checkLimit(authedLlmLimiter, userId);
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) return NextResponse.json({ error: "Type what you want to do." }, { status: 400 });

  try {
    const mem = await loadMemory(userId);
    const plan = await planJob(message, mem);
    const template = plan.templateId ? getTemplate(plan.templateId) : null;
    // Attach the template's static steps + labels so the plan card can show the tool sequence.
    return NextResponse.json({
      plan,
      template: template ? { id: template.id, label: template.label, description: template.description, steps: template.steps } : null,
    });
  } catch (err) {
    console.error("[signal/agent/plan]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not plan the job." }, { status: 500 });
  }
}
