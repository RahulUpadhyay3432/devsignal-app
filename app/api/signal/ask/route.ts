// POST /api/signal/ask
// Natural-language Q&A over the user's prospect data + web search.
// Grounded in real data — cites sources, never fabricates.

import { NextRequest, NextResponse } from "next/server";
import { loadMemory, mutateMemory, addLearnings } from "@/lib/signal/memory";
import { runAsk, distillLearnings, shouldLearnFrom } from "@/lib/signal/ask";
import { userIdFromRequest } from "@/lib/signal/auth-server";

export const maxDuration = 30;

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  let body: { question?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (!question) return NextResponse.json({ error: "Question is required." }, { status: 400 });
  if (question.length > 500) return NextResponse.json({ error: "Question too long (max 500 chars)." }, { status: 400 });

  try {
    const mem = await loadMemory(userId);
    const result = await runAsk(question, mem);
    // Continuous learning: distil durable facts from the exchange and persist them so
    // future chats stay consistent. Awaited (a small classify call) for reliability on
    // serverless; failures are swallowed so they never block the answer. Skipped for
    // greetings / smalltalk / capability messages (no durable fact to learn, saves the call).
    if (shouldLearnFrom(question)) {
      try {
        const learned = await distillLearnings(question, result.answer);
        if (learned.length) await mutateMemory(userId, (m) => addLearnings(m, learned, "chat"));
      } catch { /* learning is best-effort */ }
    }
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Ask failed.";
    console.error("[signal/ask]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
