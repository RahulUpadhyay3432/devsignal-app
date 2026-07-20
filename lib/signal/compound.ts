// Compound signal engine — stacks the real facets on one account (engagement +
// hiring + competitor-OSS + public trigger) into ONE high-conviction read with a
// plain "why now". Pure + deterministic (NO LLM, no Date.now), so it is honest by
// construction (zero fabrication) and unit-testable. A lone star stays weak; a
// genuinely stacked account scores high. No em-dashes in any returned copy.

import type { AccountTier, Evidence } from "./types";

export type FacetKind = "engagement" | "hiring" | "competitor" | "trigger" | "fit";

export interface Facet {
  kind: FacetKind;
  label: string;     // short chip: "Forked", "Starred", "Hiring", "Competitor-OSS", "Series B"
  detail: string;    // longer line: "2 engineers forked your repo"
  phrase: string;    // sentence fragment for whyNow: "forked your repo"
  strength: "strong" | "medium" | "weak";
  weight: number;    // display + whyNow ordering (higher = lead with it)
  at: string | null;
}

export interface SignalStack {
  facets: Facet[];          // ordered strongest-first
  conviction: number;       // 1-100, capped
  whyNow: string;           // deterministic one-liner naming the stack
  hasCompetitor: boolean;
  hasTrigger: boolean;
  isHiringOnly: boolean;    // the noise to demote: hiring with nothing else
  lastAt: string | null;    // most recent dated evidence
}

// Minimal shape the engine needs — satisfied by StoredAccount + the GET payloads.
export interface StackAccount {
  name: string;
  score: number;
  tier: AccountTier;
  summary: string;
  evidence: Evidence[];
  matchedKeywords?: string[];
}

const isCompetitor = (e: Evidence) => (e.source || "").endsWith(":competitor");
const labelHas = (e: Evidence, s: string) => (e.label || "").toLowerCase().includes(s);

function latestAt(evidence: Evidence[]): string | null {
  let best = 0;
  for (const e of evidence) {
    const t = e.at ? Date.parse(e.at) : NaN;
    if (!Number.isNaN(t) && t > best) best = t;
  }
  return best ? new Date(best).toISOString() : null;
}

// Pull the competitor's display name out of the account summary (the engagement
// source writes "Forked Debezium, your competitor" / "N engineers from X engaged
// Debezium"). Best-effort; falls back to a generic phrasing when unparseable.
function competitorName(summary: string): string | null {
  const s = (summary || "").trim();
  let m = s.match(/^(?:Forked|Starred)\s+(.+?),\s+your competitor$/i);
  if (m) return m[1].trim();
  m = s.match(/engaged\s+(.+?)$/i);
  if (m && !/your repo/i.test(m[1])) return m[1].trim();
  return null;
}

// Series-ish chip from a funding trigger detail ("Raised Series B (Mar 2025)" -> "Series B").
function fundingChip(detail: string): string {
  const m = (detail || "").match(/\b(Pre-seed|Seed|Series\s+[A-K])\b/i);
  return m ? m[1].replace(/series/i, "Series") : "Funding";
}

export function buildSignalStack(account: StackAccount): SignalStack {
  const ev = account.evidence ?? [];
  const facets: Facet[] = [];

  // 1) Direct engagement with YOUR repo (exclude competitor-tagged evidence).
  const own = ev.filter((e) => e.kind === "engagement" && !isCompetitor(e));
  const forks = own.filter((e) => labelHas(e, "fork"));
  const stars = own.filter((e) => labelHas(e, "star"));
  if (forks.length) {
    facets.push({
      kind: "engagement", label: "Forked",
      detail: forks.length === 1 ? "1 engineer forked your repo" : `${forks.length} engineers forked your repo`,
      phrase: forks.length === 1 ? "forked your repo" : `${forks.length} engineers forked your repo`,
      strength: "strong", weight: 100, at: latestAt(forks),
    });
  } else if (stars.length) {
    facets.push({
      kind: "engagement", label: "Starred",
      detail: stars.length === 1 ? "1 engineer starred your repo" : `${stars.length} engineers starred your repo`,
      phrase: stars.length === 1 ? "starred your repo" : `${stars.length} engineers starred your repo`,
      strength: "weak", weight: 50, at: latestAt(stars),
    });
  }

  // 2) Public triggers (funding / launch / migration) — one facet per type, strongest detail.
  const triggers = ev.filter((e) => e.kind === "trigger");
  const seenTrigger = new Set<string>();
  for (const t of triggers) {
    const type = (t.source || "").replace(/^trigger-/, "");
    if (seenTrigger.has(type)) continue;
    seenTrigger.add(type);
    if (type === "funding") {
      const chip = fundingChip(t.detail);
      facets.push({ kind: "trigger", label: chip, detail: t.detail, phrase: chip === "Funding" ? "recently raised funding" : `recently raised a ${chip}`, strength: "strong", weight: 85, at: t.at ?? null });
    } else if (type === "launch") {
      facets.push({ kind: "trigger", label: "Launched", detail: t.detail, phrase: "recently launched a product", strength: "strong", weight: 72, at: t.at ?? null });
    } else if (type === "migration") {
      facets.push({ kind: "trigger", label: "Migrating", detail: t.detail, phrase: t.detail.toLowerCase().startsWith("migrat") ? t.detail.toLowerCase() : `migrating (${t.detail})`, strength: "strong", weight: 78, at: t.at ?? null });
    }
  }

  // 3) Competitor-OSS adoption — an in-market account using a rival's open source.
  const comp = ev.filter(isCompetitor);
  if (comp.length) {
    const name = competitorName(account.summary);
    facets.push({
      kind: "competitor", label: "Competitor-OSS",
      detail: name ? `Adopting ${name}'s OSS` : "Adopting a competitor's OSS",
      phrase: name ? `adopting ${name}'s OSS` : "adopting a competitor's OSS",
      strength: "strong", weight: 80, at: latestAt(comp),
    });
  }

  // 4) Outbound ICP fit — a validated lookalike of an existing customer, NO public
  // signal. An honest outbound guess, ranked below any real signal, never dressed up.
  const fit = ev.filter((e) => e.kind === "fit");
  if (fit.length) {
    const reason = (fit[0].detail || "").trim();
    facets.push({
      kind: "fit", label: "ICP fit",
      detail: reason || "Looks like a fit for your ICP",
      phrase: reason ? reason.charAt(0).toLowerCase() + reason.slice(1) : "looks like a fit for your ICP",
      strength: "medium", weight: 65, at: latestAt(fit),
    });
  }

  // 5) Hiring in your space.
  const hiring = ev.filter((e) => e.kind === "hiring");
  if (hiring.length) {
    const role = (hiring[0].detail || "").trim();
    facets.push({
      kind: "hiring", label: "Hiring",
      detail: role ? `Hiring, ${role}` : "Hiring in your space",
      phrase: role ? `hiring (${role})` : "hiring in your space",
      strength: "medium", weight: 60, at: latestAt(hiring),
    });
  }

  facets.sort((a, b) => b.weight - a.weight);

  const hasOwnEngagement = forks.length > 0 || stars.length > 0;
  const hasCompetitor = comp.length > 0;
  const hasTrigger = seenTrigger.size > 0;
  const hasHiring = hiring.length > 0;
  const hasFit = fit.length > 0;
  const isHiringOnly = hasHiring && !hasOwnEngagement && !hasCompetitor && !hasTrigger && !hasFit;
  // A lone star is a bookmark, not dependency-level intent. The deep-dive treats
  // it as a watch, so the compound view should too.
  const loneStar = stars.length > 0 && forks.length === 0 && !hasCompetitor && !hasTrigger && !hasHiring;

  // Conviction = the base account score (already triangulates engagement + hiring)
  // plus a modest stacking bonus for facets scoring.ts does not see (competitor,
  // triggers). Capped at 100. A lone star is held below Act-now so a fork (real
  // dependency interest) and any stacked account reliably outrank a bookmark.
  const bonus = (hasCompetitor ? 4 : 0) + Math.min(seenTrigger.size, 2) * 4;
  let conviction = account.score + bonus;
  if (loneStar) conviction = Math.min(conviction, 58);
  conviction = Math.max(1, Math.min(100, Math.round(conviction)));

  return {
    facets, conviction, whyNow: buildWhyNow(facets, { isHiringOnly, loneStar }),
    hasCompetitor, hasTrigger, isHiringOnly, lastAt: latestAt(ev),
  };
}

function buildWhyNow(facets: Facet[], flags: { isHiringOnly: boolean; loneStar: boolean }): string {
  if (!facets.length) return "On your radar, but the signal is thin so far.";
  if (flags.loneStar) return "Starred your repo. Interest only, no other signal yet.";
  if (flags.isHiringOnly) return "Hiring in your space, no repo engagement from them yet.";

  const top = facets.slice(0, 3).map((f) => f.phrase);
  let sentence: string;
  if (top.length === 1) sentence = top[0];
  else if (top.length === 2) sentence = `${top[0]} and ${top[1]}`;
  else sentence = `${top[0]}, ${top[1]}, and ${top[2]}`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1) + ".";
}

// Sort key for the feed: conviction first, then richer stacks, then recency.
export function stackSort(a: { conviction: number; facets: Facet[]; lastAt: string | null }, b: { conviction: number; facets: Facet[]; lastAt: string | null }): number {
  if (b.conviction !== a.conviction) return b.conviction - a.conviction;
  if (b.facets.length !== a.facets.length) return b.facets.length - a.facets.length;
  const ta = a.lastAt ? Date.parse(a.lastAt) || 0 : 0;
  const tb = b.lastAt ? Date.parse(b.lastAt) || 0 : 0;
  return tb - ta;
}
