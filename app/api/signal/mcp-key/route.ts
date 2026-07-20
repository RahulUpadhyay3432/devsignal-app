// Per-user MCP key management (authed). GET lists the user's keys (metadata only),
// POST mints a new one (returns the plaintext ONCE), DELETE revokes one (or all).
// The MCP engine routes authenticate against these keys via resolveMcpCaller.

import { NextRequest, NextResponse } from "next/server";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { mintKey, listKeys, revokeKey } from "@/lib/mcp/keys";

export const maxDuration = 15;

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  return NextResponse.json({ keys: await listKeys(userId) });
}

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { label?: unknown };
  const label = typeof body.label === "string" ? body.label.trim() : "";
  const res = await mintKey(userId, label);
  if ("error" in res) return NextResponse.json({ error: res.error }, { status: 500 });
  // Return the plaintext key ONCE (never retrievable again) + the refreshed list.
  return NextResponse.json({ key: res.key, keys: await listKeys(userId) });
}

export async function DELETE(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const masked = new URL(req.url).searchParams.get("id")?.trim() || undefined; // last 6 of the hash, or all
  const revoked = await revokeKey(userId, masked);
  return NextResponse.json({ revoked, keys: await listKeys(userId) });
}
