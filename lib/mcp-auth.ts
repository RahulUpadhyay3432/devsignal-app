// Shared Bearer auth for the stateless engine endpoints the DevSignal MCP server calls.
// Trusted machine-to-machine key (MCP_API_KEY), NOT user OAuth: these endpoints expose
// the verification + buyer-intelligence engine to any agent that holds the key. The
// engine + the API keys stay server-side; the installable MCP server is a thin client.

import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { hashKey, lookupKey, bumpKeyUsage } from "@/lib/mcp/keys";

// The resolved caller of an MCP tool: a specific DevSignal user (per-customer key) or
// the legacy shared machine key (userId null = anonymous/shared). This is what lets an
// agent call be ATTRIBUTED + metered + captured (Phase 3), while keeping the old shared
// MCP_API_KEY working so nothing that already integrates breaks.
export interface McpCaller { userId: string | null; }

/**
 * Resolve + authorize the caller. Returns a NextResponse (401/500) to short-circuit when
 * the key is missing/invalid, else the McpCaller. Order: legacy shared env key first
 * (fast, attributes to no user), then a per-customer key looked up by its hash (metered).
 */
export async function resolveMcpCaller(req: NextRequest): Promise<McpCaller | NextResponse> {
  const header = req.headers.get("authorization") ?? "";
  const presented = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!presented) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const shared = process.env.MCP_API_KEY;
  if (shared && presented === shared) return { userId: null }; // legacy shared key, still valid

  const h = hashKey(presented);
  const rec = await lookupKey(h);
  if (rec && !rec.revoked) {
    void bumpKeyUsage(h); // best-effort metering, never blocks the call
    return { userId: rec.userId };
  }

  if (!shared) return NextResponse.json({ error: "MCP auth not configured." }, { status: 500 });
  return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
}

/** Coerce to a trimmed string array, capped. */
export function strArray(v: unknown, cap: number): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean).slice(0, cap);
}

/** Coerce to a customers list [{name, note?}], capped. */
export function customerArray(v: unknown, cap: number): { name: string; note?: string }[] {
  if (!Array.isArray(v)) return [];
  const out: { name: string; note?: string }[] = [];
  for (const x of v) {
    if (typeof x === "string" && x.trim()) out.push({ name: x.trim() });
    else if (x && typeof x === "object" && typeof (x as { name?: unknown }).name === "string") {
      const o = x as { name: string; note?: unknown };
      out.push({ name: o.name.trim(), note: typeof o.note === "string" ? o.note.trim() : undefined });
    }
    if (out.length >= cap) break;
  }
  return out;
}
