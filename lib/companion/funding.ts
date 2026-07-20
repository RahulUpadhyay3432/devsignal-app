// Funding-series resolver — for the "Your read" account-row meta line.
// Given resolved company names, search Serper for each company's funding stage
// (Pre-seed / Seed / Series A..J) and return ONLY what is genuinely found. Real
// data or nothing: a company whose series cannot be confirmed is simply absent
// from the result, and the UI falls back to the real signal. No LLM, no guessing.
//
// Collision guard: a series is accepted only when the company NAME and the series
// appear in the SAME result snippet, so "Acme raised Series B" cannot leak in from
// a different Acme. Degrades to empty without a SERPER_API_KEY.

import "server-only";
import { serperSearch, type SerperResponse } from "@/lib/providers/serper";
import { withCache } from "@/lib/cache";
import { isAcademicOrInstitution } from "@/lib/signal/util";

const TTL_FUNDING = 7 * 24 * 60 * 60 * 1_000; // a week — funding stage is stable
const MAX_COMPANIES = 12;

export interface FundingStage {
  series: string; // "Pre-seed" | "Seed" | "Series A".."Series J"
}

function norm(company: string): string {
  return company.toLowerCase().trim();
}

// Word-boundary name match (not substring), so a short name like "lfw" cannot leak in
// from "lfw" buried inside a URL or another word. The company must appear as its own
// token in the blurb.
function nameInText(nameLower: string, text: string): boolean {
  const n = nameLower.trim();
  if (n.length < 3) return false;
  const re = new RegExp(`(?:^|[^a-z0-9])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:[^a-z0-9]|$)`, "i");
  return re.test(text);
}

// Pull a funding series out of one blurb, or null. Series letters are the most
// reliable; seed needs a funding-context word nearby so plain "seed" never matches.
function matchSeries(text: string): string | null {
  const m = text.match(/\bSeries\s+([A-J])\b/i);
  if (m) return `Series ${m[1].toUpperCase()}`;
  if (/\bpre-?seed\b/i.test(text)) return "Pre-seed";
  if (/\bseed[-\s](round|funding|stage|investment)\b/i.test(text) || /\braised[^.]{0,30}\bseed\b/i.test(text)) return "Seed";
  return null;
}

// Accept a series only when the company name and the series live in the same blurb.
function extractSeries(company: string, resp: SerperResponse): string | null {
  const name = norm(company);
  const blurbs: string[] = [];
  if (resp.answerBox) blurbs.push(`${resp.answerBox.answer ?? ""} ${resp.answerBox.snippet ?? ""}`);
  for (const o of resp.organic.slice(0, 6)) blurbs.push(`${o.title} ${o.snippet}`);
  for (const b of blurbs) {
    if (!nameInText(name, b)) continue;
    const s = matchSeries(b);
    if (s) return s;
  }
  return null;
}

// Cached per company. Always returns an object (series null when unknown) so the
// cache can remember misses too and we don't re-search every load.
async function resolveOne(company: string): Promise<{ series: string | null }> {
  const key = process.env.SERPER_API_KEY;
  if (!key) return { series: null };
  if (isAcademicOrInstitution(company)) return { series: null }; // a university has no funding "stage"
  return withCache<{ series: string | null }>(`funding:${norm(company)}`, TTL_FUNDING, async () => {
    try {
      const resp = await serperSearch(`"${company}" startup funding round raised`, key, { num: 6 });
      return { series: extractSeries(company, resp) };
    } catch {
      return { series: null };
    }
  });
}

// Best-effort recency for ONE company: a year (2019-2029) or "Month Year", parsed
// only from a snippet that also names the company AND a funding context word, so a
// stray date can't leak in. Null when nothing is confidently found.
const MONTHS = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
function extractWhen(company: string, resp: SerperResponse): string | null {
  const name = norm(company);
  const blurbs: string[] = [];
  if (resp.answerBox) blurbs.push(`${resp.answerBox.answer ?? ""} ${resp.answerBox.snippet ?? ""}`);
  for (const o of resp.organic.slice(0, 6)) blurbs.push(`${o.title} ${o.snippet}`);
  for (const b of blurbs) {
    if (!nameInText(name, b)) continue;
    if (!/\b(raised|funding|round|seed|series|investment|led by)\b/i.test(b)) continue;
    const my = b.match(new RegExp(`\\b(${MONTHS})\\s+(20[12]\\d)\\b`, "i"));
    if (my) return `${my[1][0].toUpperCase()}${my[1].slice(1, 3).toLowerCase()} ${my[2]}`;
    const y = b.match(/\b(20[12]\d)\b/);
    if (y) return y[1];
  }
  return null;
}

/**
 * Resolve the funding stage + best-effort timeline for ONE company (the user's own).
 * Right-or-absent: series/when are only set when genuinely found in a name-matched,
 * funding-context snippet. No LLM, no guessing. Cached for a week.
 */
export async function resolveCompanyFunding(company: string): Promise<{ series?: string; when?: string }> {
  const name = company.trim();
  const key = process.env.SERPER_API_KEY;
  if (!name || !key) return {};
  if (isAcademicOrInstitution(name)) return {}; // never invent a "Series A" for a university (the Gatech bug)
  return withCache<{ series?: string; when?: string }>(`funding2:${norm(name)}`, TTL_FUNDING, async () => {
    try {
      const resp = await serperSearch(`"${name}" startup funding round raised`, key, { num: 6 });
      const series = extractSeries(name, resp) ?? undefined;
      const when = extractWhen(name, resp) ?? undefined;
      return { ...(series ? { series } : {}), ...(when ? { when } : {}) };
    } catch {
      return {};
    }
  });
}

/**
 * Resolve funding series for a set of companies. Returns a map of only the
 * companies whose series was genuinely found (keyed by the input name verbatim).
 */
export async function resolveFundingStages(companies: string[]): Promise<Record<string, FundingStage>> {
  const uniq = [...new Set(companies.map((c) => c.trim()).filter(Boolean))].slice(0, MAX_COMPANIES);
  const out: Record<string, FundingStage> = {};
  await Promise.all(
    uniq.map(async (c) => {
      const r = await resolveOne(c);
      if (r.series) out[c] = { series: r.series };
    })
  );
  return out;
}
