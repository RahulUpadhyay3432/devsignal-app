// Public-trigger scrapers — the "live automation" layer. For an account we already
// track, scrape the open web for HIGH-VALUE, time-stamped trigger events (a funding
// round, a recent product launch) and fold them into the account's evidence as kind
// "trigger" so they stack into the compound signal.
//
// Honest by construction: real-or-absent, collision-guarded (the company name AND
// the trigger word must live in the SAME result snippet, so a different "Acme"
// cannot leak in), cached, and best-effort (a scrape failure yields nothing, never
// a fabricated event). Degrades to empty without a SERPER_API_KEY. No em-dashes.
//
// On MIGRATION ("company switched off a competitor"): deliberately NOT scraped from
// the open web. We tried; generic search cannot tell a real vendor switch from a
// database-schema migration, a code refactor ("replacing X with Y"), or a news
// aggregator co-mention, and a false buying signal would break the product's whole
// premise of honesty. The trustworthy version of that signal is the DETERMINISTIC
// competitor-OSS facet (real GitHub engagement with a rival's repo), already in the
// compound stack. Revisit migration only with a structured tech-stack data source.

import "server-only";
import { serperSearch, type SerperResponse } from "@/lib/providers/serper";
import { resolveCompanyFunding } from "@/lib/companion/funding";
import { withCache } from "@/lib/cache";
import { isAcademicOrInstitution } from "./util";
import type { Evidence, Trigger } from "./types";

const TTL_DAY = 24 * 60 * 60 * 1_000;     // launch changes slowly
const DEFAULT_TOP_N = 8;                  // bound the per-rescan scrape
const CONCURRENCY = 4;

const norm = (s: string) => s.toLowerCase().trim();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const clip = (s: string, n = 160) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s).trim();

// A name is only safe to scrape when it is DISTINCTIVE enough that a web search can
// resolve it to the real company. Short names, bare initialisms, and academic /
// institutional names collide constantly (a 3-letter "LFW" matches anything; "Gatech"
// is a university, not a funded startup), so they get no triggers. Better to miss.
// The academic check is the single shared isAcademicOrInstitution (lib/signal/util).
export function isScrapeableName(name: string): boolean {
  const n = (name || "").trim();
  if (n.length < 4) return false;                 // too short / ambiguous (LFW, LCP)
  if (/^[A-Z0-9]{2,5}$/.test(n)) return false;    // bare initialism (GTECH, ACME-style caps)
  if (isAcademicOrInstitution(n)) return false;   // institutions are not GTM accounts
  return true;
}

interface Snippet { text: string; link?: string; date: string | null }

// Collect candidate blurbs from a Serper response (answer box + top organic).
function blurbs(resp: SerperResponse): Snippet[] {
  const out: Snippet[] = [];
  if (resp.answerBox) out.push({ text: `${resp.answerBox.answer ?? ""} ${resp.answerBox.snippet ?? ""}`.trim(), link: undefined, date: null });
  for (const o of resp.organic.slice(0, 5)) out.push({ text: `${o.title} ${o.snippet}`.trim(), link: o.link, date: o.date });
  return out;
}

// The collision guard: the FIRST blurb where the company appears as its OWN token
// (word-boundary, not substring), the verb matches, and any extra predicate holds.
function firstMatch(company: string, resp: SerperResponse, verb: RegExp, extra?: (b: Snippet) => boolean): Snippet | null {
  const re = new RegExp(`(?:^|[^a-z0-9])${escapeRe(norm(company))}(?:[^a-z0-9]|$)`, "i");
  for (const b of blurbs(resp)) {
    if (!re.test(b.text)) continue;
    if (!verb.test(b.text)) continue;
    if (extra && !extra(b)) continue;
    return b;
  }
  return null;
}

// A launch is only a TRIGGER when it is genuinely recent. Undated/evergreen pages
// (a newsroom index, a product page) are dropped: "Launched" must mean "just
// launched", or it fires on every active company and means nothing.
const LAUNCH_RECENT_DAYS = 120;
function recentLaunch(date: string | null): boolean {
  if (!date) return false; // undated / evergreen -> not a timely trigger
  const rel = date.match(/(\d+)\s*(hour|day|week|month|year)s?\s+ago/i);
  if (rel) {
    const n = parseInt(rel[1], 10);
    const days = { hour: 0, day: n, week: n * 7, month: n * 30, year: n * 365 }[rel[2].toLowerCase()] ?? 9_999;
    return days <= LAUNCH_RECENT_DAYS;
  }
  const t = Date.parse(date); // "Apr 15, 2024" / "June 9, 2026"
  if (Number.isNaN(t)) return false;
  const ageDays = (Date.now() - t) / 86_400_000;
  return ageDays >= -7 && ageDays <= LAUNCH_RECENT_DAYS; // recent, and not absurdly future-dated
}

// A raise is only a TIMELY trigger when it is genuinely recent. An old or undated
// round is real STAGE CONTEXT (it still shows as "their stage") but it is NOT a "why
// now" event: a 2019 Series A must never fire as a fresh trigger or a buying window.
const FUNDING_RECENT_DAYS = 730; // ~24 months
function fundingIsRecent(when?: string): boolean {
  if (!when) return false; // undated -> cannot confirm it is timely
  const yearMatch = when.match(/\b(20[12]\d)\b/);
  if (!yearMatch) return false;
  // "Mar 2022" (has a month) -> parse the real date; else year-only -> last ~2 years.
  if (/[a-z]/i.test(when)) {
    const t = Date.parse(when);
    if (!Number.isNaN(t)) {
      const ageDays = (Date.now() - t) / 86_400_000;
      return ageDays >= -45 && ageDays <= FUNDING_RECENT_DAYS;
    }
  }
  const year = parseInt(yearMatch[1], 10);
  const nowYear = new Date(Date.now()).getFullYear();
  return year >= nowYear - 2 && year <= nowYear + 1;
}

// 1) FUNDING — reuse the collision-guarded resolver (cached a week internally). Only
// fires for a RECENT, dated raise; an old/undated round is stage context, not a trigger.
async function fundingTrigger(company: string): Promise<Trigger | null> {
  const f = await resolveCompanyFunding(company);
  if (!f.series || !fundingIsRecent(f.when)) return null;
  return { type: "funding", detail: `Raised ${f.series} (${f.when})`, at: undefined, source: "funding-resolver" };
}

// 2) LAUNCH — a real, RECENT product launch/announcement, name-matched. "ships" is
// deliberately excluded ("ship" is generic dev vocabulary that fires on pricing pages).
const LAUNCH_VERB = /\b(launch(?:es|ed)?|unveil(?:s|ed)?|now available|general availability|introduc(?:es|ed))\b/i;
async function launchTrigger(company: string, key: string): Promise<Trigger | null> {
  return withCache<{ t: Trigger | null }>(`trigger:launch:v4:${norm(company)}`, TTL_DAY, async () => {
    try {
      const resp = await serperSearch(`"${company}" (launches OR "now available" OR "general availability" OR unveils OR introduces)`, key, { num: 5 });
      const hit = firstMatch(company, resp, LAUNCH_VERB, (b) => recentLaunch(b.date));
      if (!hit) return { t: null };
      return { t: { type: "launch", detail: clip(hit.text), at: hit.date ?? undefined, url: hit.link, source: "serper" } };
    } catch {
      return { t: null };
    }
  }).then((r) => r.t);
}

/**
 * Discover the public triggers for ONE company. Real-or-absent: returns only
 * genuinely found, name-matched events (funding + recent launch).
 */
export async function discoverPublicTriggers(company: string): Promise<Trigger[]> {
  const name = (company || "").trim();
  if (!name || !isScrapeableName(name)) return [];
  const key = process.env.SERPER_API_KEY || "";

  const results = await Promise.allSettled([
    fundingTrigger(name),
    key ? launchTrigger(name, key) : Promise.resolve<Trigger | null>(null),
  ]);
  return results
    .map((r) => (r.status === "fulfilled" ? r.value : null))
    .filter((t): t is Trigger => t !== null);
}

async function mapBounded<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  }
  return out;
}

/**
 * Scrape public triggers for the TOP-N accounts by score. Returns a map of
 * accountId -> triggers (only accounts with at least one real trigger). Bounded +
 * best-effort: the whole thing resolves even if individual scrapes fail.
 */
export async function discoverTriggersForTop(
  accounts: { id: string; name: string; score: number }[],
  opts: { topN?: number } = {},
): Promise<Record<string, Trigger[]>> {
  const top = [...accounts]
    .filter((a) => a.id && a.name && a.name.trim().length > 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.topN ?? DEFAULT_TOP_N);

  const pairs = await mapBounded(top, CONCURRENCY, async (a) => ({
    id: a.id,
    triggers: await discoverPublicTriggers(a.name).catch(() => [] as Trigger[]),
  }));

  const out: Record<string, Trigger[]> = {};
  for (const p of pairs) if (p.triggers.length) out[p.id] = p.triggers;
  return out;
}

// ─── Evidence conversion + idempotent merge ───────────────────────────────────

export function triggerToEvidence(t: Trigger): Evidence {
  return {
    source: `trigger-${t.type}`,
    kind: "trigger",
    label: t.type,
    detail: t.detail,
    url: t.url,
    postingId: `trigger:${t.type}`,
    matchedKeywords: [],
    at: t.at,
  };
}

const triggerTypeOf = (e: Evidence): string => (e.source || "").replace(/^trigger-/, "");

// Replace an account's trigger evidence with the freshly-validated set (clearing ALL
// prior triggers first). Called for every considered account each rescan, so a stale
// or no-longer-valid trigger (an earlier collision, or a name that no longer scrapes)
// never lingers. Non-trigger evidence is untouched.
export function setTriggerEvidence(existing: Evidence[], triggers: Trigger[]): Evidence[] {
  const kept = existing.filter((e) => e.kind !== "trigger");
  return [...kept, ...triggers.map(triggerToEvidence)];
}

// The trigger types already present on an account (to tell genuinely-new from refresh).
export function existingTriggerTypes(evidence: Evidence[]): Set<string> {
  return new Set(evidence.filter((e) => e.kind === "trigger").map(triggerTypeOf));
}
