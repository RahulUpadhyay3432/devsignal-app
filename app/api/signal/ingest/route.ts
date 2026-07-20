// POST /api/signal/ingest — the worker bridge ingestion endpoint.
//
// agent-reach runs on a separate box (it needs local shell + logged-in cookies, which
// Vercel serverless cannot host). That worker gathers Twitter / Reddit / LinkedIn
// signals and POSTs them here to land in each user's signal memory. Trusted
// machine-to-machine auth via INGEST_SECRET (same Bearer pattern as the cron), NOT user
// OAuth, because the worker acts for all users.
//
// Honesty by construction: social items are POINTERS (real title + permalink + date +
// author), host-allowlisted, dated (undated/stale/future dropped), deduped by normalised
// URL, capped. Buyer contacts are stored only when the worker confirmed name + company.
// Idempotent: re-POSTing the same batch is a no-op. No LLM.

import { NextRequest, NextResponse } from "next/server";
import { mutateMemory, loadMemory } from "@/lib/signal/memory";
import { mcpLimiter, checkLimit } from "@/lib/ratelimit";
import { normaliseUrl } from "@/lib/signal/community-listen";
import type { SignalMemory, SocialMention, SocialSource, BuyerContact } from "@/lib/signal/types";

export const maxDuration = 30;

const SOCIAL_CAP = 60;            // max social items kept per user (newest-first)
const REQ_SOCIAL_CAP = 200;       // max items accepted in one request
const REQ_CONTACTS_CAP = 100;     // max contacts accepted in one request
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1_000; // drop social older than ~90 days
const CLOCK_SKEW_MS = 36 * 60 * 60 * 1_000;   // tolerate a worker clock up to ~36h ahead

const SOURCE_HOSTS: Record<SocialSource, string[]> = {
  Twitter: ["twitter.com", "x.com"],
  Reddit: ["reddit.com"],
  LinkedIn: ["linkedin.com"],
};
function str(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t ? t.slice(0, max) : undefined;
}

function hostMatches(url: string, hosts: string[]): boolean {
  let h = "";
  try { h = new URL(url).hostname.replace(/^www\./, "").toLowerCase(); } catch { return false; }
  return hosts.some((d) => h === d || h.endsWith(`.${d}`));
}

// Validate + normalise one raw social item. Returns null when it fails any honesty gate
// (bad source/host/date, missing fields) so the worker can be sloppy and we stay clean.
function cleanSocial(raw: unknown, nowMs: number): SocialMention | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;

  const kind = o.kind === "competitor" || o.kind === "category" ? o.kind : null;
  if (!kind) return null;

  const source = (["Twitter", "Reddit", "LinkedIn"] as const).find((s) => s === o.source) ?? null;
  if (!source) return null;

  const title = str(o.title, 300);
  const url = str(o.url, 600);
  if (!title || !url) return null;
  if (!hostMatches(url, SOURCE_HOSTS[source])) return null; // host must match the claimed source

  const t = typeof o.at === "string" ? Date.parse(o.at) : NaN;
  if (Number.isNaN(t)) return null;                 // undated -> dropped (never invent a date)
  if (t > nowMs + CLOCK_SKEW_MS) return null;       // future-dated -> dropped
  if (nowMs - t > MAX_AGE_MS) return null;          // stale -> dropped

  return {
    kind,
    title,
    source,
    url,
    at: new Date(t).toISOString(),
    author: str(o.author, 80),
    competitor: str(o.competitor, 80),
    companyId: str(o.companyId, 120),
    ingestedAt: new Date(nowMs).toISOString(),
  };
}

interface CleanContact { companyId: string; contact: BuyerContact }

function cleanContact(raw: unknown, nowISO: string): CleanContact | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const companyId = str(o.companyId, 120);
  const c = (o.contact && typeof o.contact === "object" ? o.contact : {}) as Record<string, unknown>;
  const name = str(c.name, 120);
  if (!companyId || !name) return null;
  const linkedinUrl = str(c.linkedinUrl, 400);
  // A LinkedIn URL must actually be on linkedin.com, else drop just that field.
  const safeLinkedin = linkedinUrl && hostMatches(linkedinUrl, ["linkedin.com"]) ? linkedinUrl : undefined;
  return {
    companyId,
    contact: {
      name,
      title: str(c.title, 120),
      company: str(c.company, 120),
      linkedinUrl: safeLinkedin,
      handle: str(c.handle, 80),
      confirmedAt: nowISO,
    },
  };
}

export async function POST(req: NextRequest): Promise<Response> {
  const secret = process.env.INGEST_SECRET;
  if (!secret) return NextResponse.json({ error: "INGEST_SECRET not configured." }, { status: 500 });
  if ((req.headers.get("authorization") ?? "") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const limited = await checkLimit(mcpLimiter, req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "anonymous");
  if (limited) return limited;

  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  const b = body as Record<string, unknown>;

  const userId = str(b.userId, 200);
  if (!userId) return NextResponse.json({ error: "userId is required." }, { status: 400 });

  const rawSocial = Array.isArray(b.social) ? b.social.slice(0, REQ_SOCIAL_CAP) : [];
  const rawContacts = Array.isArray(b.contacts) ? b.contacts.slice(0, REQ_CONTACTS_CAP) : [];

  const nowMs = Date.now();
  const nowISO = new Date(nowMs).toISOString();
  const social = rawSocial.map((r) => cleanSocial(r, nowMs)).filter((s): s is SocialMention => !!s);
  const contacts = rawContacts.map((r) => cleanContact(r, nowISO)).filter((c): c is CleanContact => !!c);

  if (!social.length && !contacts.length) {
    return NextResponse.json({ ok: true, social: { received: rawSocial.length, accepted: 0, stored: 0 }, contacts: { received: rawContacts.length, accepted: 0 } });
  }

  // Only write to a REAL, existing user. So a leaked INGEST_SECRET cannot fabricate
  // memory docs for arbitrary userIds; at worst it adds capped, pointer-only social to a
  // user who already exists (and the rate limit bounds that). Deeper fix (per-worker
  // identity instead of a shared secret) is parked.
  const target = await loadMemory(userId);
  if (!target.baseline && target.scanCount === 0) {
    return NextResponse.json({ error: "Unknown user." }, { status: 404 });
  }

  try {
    const stored = await mutateMemory(userId, (m: SignalMemory) => {
      let storedSocial = 0;
      if (social.length) {
        const existing = m.social ?? [];
        const seen = new Set(existing.map((s) => normaliseUrl(s.url)));
        const fresh = social.filter((s) => {
          const k = normaliseUrl(s.url);
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
        storedSocial = fresh.length;
        // Merge, re-drop anything now older than the window, newest-first, cap.
        const cutoff = nowMs - MAX_AGE_MS;
        m.social = [...fresh, ...existing]
          .filter((s) => { const t = Date.parse(s.at); return !Number.isNaN(t) && t >= cutoff; })
          .sort((a, b2) => (Date.parse(b2.at) || 0) - (Date.parse(a.at) || 0))
          .slice(0, SOCIAL_CAP);
      }
      if (contacts.length) {
        const map = m.contacts ?? {};
        for (const c of contacts) map[c.companyId] = c.contact;
        m.contacts = map;
      }
      return { storedSocial, storedContacts: contacts.length };
    });

    return NextResponse.json({
      ok: true,
      social: { received: rawSocial.length, accepted: social.length, stored: stored.storedSocial },
      contacts: { received: rawContacts.length, accepted: stored.storedContacts },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Ingest failed.";
    console.error("[signal/ingest]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
