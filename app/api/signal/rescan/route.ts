// POST /api/signal/rescan — manual rescan trigger.
// Authenticated: requires Bearer token. Runs the full read pipeline on the user's
// baselined repo, stores a new snapshot, computes the delta, and returns it.

import { NextRequest, NextResponse } from "next/server";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { runRescan } from "@/lib/signal/rescan";

export const maxDuration = 120;

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const result = await runRescan(userId);
  if (!result) {
    return NextResponse.json(
      { error: "No baseline found or rescan failed. Set a baseline first." },
      { status: 404 },
    );
  }

  return NextResponse.json({
    delta: result.delta,
    digest: result.digest,
    firstMove: result.firstMove,
    snapshotAt: result.snapshotAt,
  });
}
