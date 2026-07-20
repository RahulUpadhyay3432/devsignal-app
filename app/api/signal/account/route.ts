// POST /api/signal/account
// Per-account memory mutations: set status (pursued/contacted/dismissed/won) or
// log outreach (channel + optional outcome). Both persist to the user's memory.

import { NextRequest, NextResponse } from "next/server";
import { mutateMemory, setStatus, logOutreach } from "@/lib/signal/memory";
import { syncOutcomes } from "@/lib/signal/outcomes";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import type { AccountStatus, OutreachChannel } from "@/lib/signal/types";

export const maxDuration = 15;

const STATUSES: AccountStatus[] = ["new", "pursued", "contacted", "dismissed", "won"];
const CHANNELS: OutreachChannel[] = ["email", "linkedin", "twitter", "github", "other"];

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  let body: { accountId?: string; action?: string; status?: string; channel?: string; outcome?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const accountId = String(body.accountId ?? "").trim();
  if (!accountId) return NextResponse.json({ error: "Missing accountId." }, { status: 400 });

  // Validate before mutating so a bad request never enters the memory write.
  const status = String(body.status ?? "") as AccountStatus;
  const channel = String(body.channel ?? "other") as OutreachChannel;
  if (body.action === "status") {
    if (!STATUSES.includes(status)) return NextResponse.json({ error: "Unknown status." }, { status: 400 });
  } else if (body.action === "outreach") {
    if (!CHANNELS.includes(channel)) return NextResponse.json({ error: "Unknown channel." }, { status: 400 });
  } else {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  }

  try {
    const result = await mutateMemory(userId, (mem) => {
      const account = body.action === "status"
        ? setStatus(mem, accountId, status)
        : logOutreach(mem, accountId, channel, body.outcome ? String(body.outcome) : undefined);
      return { account, outreachCount: mem.outreach.length };
    });

    if (!result.account) return NextResponse.json({ error: "Account not found in memory." }, { status: 404 });

    // A won/dismissed change feeds the anonymized cross-customer outcome loop (Phase 2).
    // Best-effort, never blocks or fails the status update.
    if (body.action === "status" && (status === "won" || status === "dismissed")) {
      await syncOutcomes(userId).catch(() => {});
    }

    return NextResponse.json({ account: result.account, outreachCount: result.outreachCount });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Update failed.";
    console.error("[signal/account]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
