// GET /api/companion/relationships — the Customers + Contacts surfaces.
// Authed, NO LLM, no rate-limit cost. Deterministic, real-or-absent:
//   companies.won   = accounts the user marked WON (their real customers)
//   companies.mined = customer logos we read off the user's own site (mem.customers)
//   contacts        = the real, nameable person per account: a worker-confirmed
//                     buyer contact when we have one, else the warmest human from
//                     the public engagement (forker > starrer). Accounts with no
//                     nameable person are simply omitted (honest thinness, never a
//                     fabricated stakeholder).

import { NextRequest, NextResponse } from "next/server";
import { loadMemory } from "@/lib/signal/memory";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { pickWarmestHuman, topSignal } from "@/lib/companion/deepdive";
import type { StoredAccount } from "@/lib/signal/types";

export const maxDuration = 15;

interface WonCompany { id: string; name: string; url: string | null; score: number; since: string; topSignal: string }
interface ContactRow {
  accountId: string; accountName: string; accountUrl: string | null; score: number; tier: string;
  name: string; handle: string | null; title: string | null; company: string | null;
  linkedinUrl: string | null; kind: "confirmed" | "engager"; at: string | null; label: string | null;
}

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  try {
    const mem = await loadMemory(userId);
    const all = Object.values(mem.accounts).filter((a) => !a.invalid);

    // Won accounts = the user's real customers (they marked the outcome).
    const won: WonCompany[] = all
      .filter((a: StoredAccount) => a.status === "won")
      .map((a) => ({
        id: a.id,
        name: a.name,
        url: a.url ?? null,
        score: a.score,
        since: a.statusAt ?? a.firstSeenAt,
        topSignal: topSignal(a.evidence ?? []).text,
      }))
      .sort((a, b) => Date.parse(b.since || "") - Date.parse(a.since || ""));

    // Customer logos mined from the user's own website (already validated at extraction).
    const mined = (mem.customers ?? []).map((c) => ({ name: c.name, note: c.note ?? "" }));

    // One real, nameable contact per account: the worker-confirmed buyer first, else
    // the warmest public human. Accounts with neither are omitted.
    const contacts: ContactRow[] = [];
    for (const a of all) {
      const confirmed = mem.contacts?.[a.id];
      if (confirmed?.name) {
        contacts.push({
          accountId: a.id, accountName: a.name, accountUrl: a.url ?? null, score: a.score, tier: a.tier,
          name: confirmed.name, handle: confirmed.handle ?? null, title: confirmed.title ?? null,
          company: confirmed.company ?? null, linkedinUrl: confirmed.linkedinUrl ?? null,
          kind: "confirmed", at: confirmed.confirmedAt ?? null, label: null,
        });
        continue;
      }
      const warm = pickWarmestHuman(a.evidence ?? []);
      if (warm?.name) {
        contacts.push({
          accountId: a.id, accountName: a.name, accountUrl: a.url ?? null, score: a.score, tier: a.tier,
          name: warm.name, handle: warm.handle || null, title: null, company: null, linkedinUrl: null,
          kind: "engager", at: warm.at ?? null, label: warm.label,
        });
      }
    }
    // Confirmed buyers first, then by account intent score, then most recent.
    contacts.sort((x, y) => {
      if (x.kind !== y.kind) return x.kind === "confirmed" ? -1 : 1;
      if (y.score !== x.score) return y.score - x.score;
      return Date.parse(y.at || "") - Date.parse(x.at || "");
    });

    return NextResponse.json({
      companies: { won, mined },
      contacts: contacts.slice(0, 300),
      confirmedCount: contacts.filter((c) => c.kind === "confirmed").length,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not load your customers and contacts.";
    console.error("[companion/relationships GET]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
