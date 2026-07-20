// GET  /api/signal/chat — load the user's saved chat threads.
// POST /api/signal/chat — persist the user's chat threads (replace the set).
// Authed, no LLM. Threads survive reload, re-login, and tab switches.

import { NextRequest, NextResponse } from "next/server";
import { loadChat, saveChat } from "@/lib/signal/chat-store";
import { userIdFromRequest } from "@/lib/signal/auth-server";

export const maxDuration = 15;

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  try {
    return NextResponse.json({ threads: await loadChat(userId) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not load chat.";
    console.error("[signal/chat GET]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  try {
    const body = (await req.json().catch(() => ({}))) as { threads?: unknown };
    const threads = Array.isArray(body.threads) ? body.threads : [];
    await saveChat(userId, threads);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not save chat.";
    console.error("[signal/chat POST]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
