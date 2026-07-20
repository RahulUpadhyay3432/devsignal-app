// POST /api/companion/draft — draft an outreach message for one scanned account.
// Authed + rate-limited. Grounds the draft in the account's real signals (and the
// recommended move, if the client passes one). Returns { message }.

import { NextRequest, NextResponse } from "next/server";
import { loadMemory } from "@/lib/signal/memory";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { buildAccountSignal, resolveUserTool } from "@/lib/companion/accounts";
import { generateDraft } from "@/lib/companion/draft";
import { authedLlmLimiter, checkLimit } from "@/lib/ratelimit";

export const maxDuration = 30;

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const limited = await checkLimit(authedLlmLimiter, userId);
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as { id?: unknown; move?: unknown };
  const id = String(body.id ?? "").trim();
  if (!id) return NextResponse.json({ error: "Missing account id." }, { status: 400 });

  try {
    const mem = await loadMemory(userId);
    const account = mem.accounts?.[id];
    if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });

    const userTool = resolveUserTool(mem);
    const signal = buildAccountSignal(account);
    const move = String(body.move ?? "").trim();
    const context = move ? `${signal}\n\nRecommended move: ${move}` : signal;

    const message = await generateDraft(userTool, account.name, context);
    if (!message) return NextResponse.json({ error: "Couldn't draft a message right now. Try again." }, { status: 502 });

    return NextResponse.json({ message });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Could not draft the message.";
    console.error("[companion/draft]", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
