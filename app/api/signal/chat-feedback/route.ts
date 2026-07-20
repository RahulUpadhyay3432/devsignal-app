// POST /api/signal/chat-feedback — record a thumbs reaction on a chat answer and
// distil it into a durable preference learning, so the assistant adapts to what the
// user finds useful. Part of the learning loop alongside chat distillation + notes.

import { NextRequest, NextResponse } from "next/server";
import { mutateMemory, addLearnings } from "@/lib/signal/memory";
import { feedbackLearning } from "@/lib/signal/ask";
import { userIdFromRequest } from "@/lib/signal/auth-server";

export const maxDuration = 15;

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  let body: { verdict?: unknown; why?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const verdict = body.verdict === "helpful" || body.verdict === "not-useful" ? body.verdict : null;
  if (!verdict) return NextResponse.json({ error: "verdict must be 'helpful' or 'not-useful'." }, { status: 400 });
  const why = typeof body.why === "string" ? body.why : "";

  const learning = feedbackLearning(verdict, why);
  if (learning) await mutateMemory(userId, (m) => addLearnings(m, [learning], "feedback"));

  return NextResponse.json({ ok: true, learned: learning ?? null });
}
