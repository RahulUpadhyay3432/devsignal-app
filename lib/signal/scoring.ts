// Account scoring. A base score from the account's signals, nudged by adaptive
// weights derived from the signals that varied across *this user's* wins.
//
// Note on adaptivity: every account here carries a "hiring" + "keyword" signal
// (we only surface ICP-matched hiring posts), so those are constants, not
// differentiators. The levers that actually vary across wins are remote-friendly
// and senior-led roles — those are what adaptive scoring tunes.

import type { DiscoveredAccount, ScoredAccount, SignalFamily, SignalMemory, FitBand, FiredDimension, IcpRubric } from "./types";

const BASE: Record<SignalFamily, number> = {
  hiring: 26,     // floor for outbound (HN-hiring) accounts
  // Direct engagement is the highest-intent signal, so its floor clears the HN
  // ceiling (26 + 4·12 + 8 + 9 = 91): every engager outranks the best outbound
  // lead, and ICP-keyword matches differentiate within the engagement tier.
  engagement: 92,
  keyword: 12,    // per matched ICP keyword, capped
  remote: 8,
  senior: 9,
  // Persona fit: the posting hires the EXACT role the user sells into (from the
  // intake role picker). A constant, not adaptive, so persona-fit reliably
  // outranks a generic keyword-only hit.
  role: 10,
  // Outbound ICP fit (a validated lookalike of an existing customer, no public
  // signal). Floors ABOVE generic hiring (26) but well BELOW any real engagement
  // (92): an outbound guess is worth pursuing but ranks under a warm signal. Honest.
  fit: 45,
};
const KEYWORD_CAP = 4;

const LABEL: Record<SignalFamily, string> = {
  hiring: "hiring-signal", engagement: "engagement-signal", keyword: "keyword-match", remote: "remote-role", senior: "senior-role", role: "role-fit", fit: "icp-fit",
};
const WIN_DESC: Partial<Record<SignalFamily, string>> = {
  remote: "remote-friendly", senior: "senior-led",
};

// Adaptive boost in [0, 0.5] per *varying* family (remote/senior), from how often
// it preceded the user's wins.
export function adaptiveBoost(mem: SignalMemory): { boost: Partial<Record<SignalFamily, number>>; note: string | null } {
  const tally = mem.wonSignalTally;
  // One won account = one win, regardless of how many signal families it carries
  // (a triangulated account has both engagement + hiring — don't double-count).
  const wins = Object.values(mem.accounts).filter((a) => a.status === "won").length;
  if (wins < 1) return { boost: {}, note: null };

  const boost: Partial<Record<SignalFamily, number>> = {};
  for (const fam of ["remote", "senior"] as SignalFamily[]) {
    const c = tally[fam] ?? 0;
    if (c) boost[fam] = Math.min(0.5, (c / wins) * 0.5);
  }

  const top = ([["remote", tally.remote ?? 0], ["senior", tally.senior ?? 0]] as [SignalFamily, number][])
    .sort((a, b) => b[1] - a[1])[0];
  const note = top && top[1] >= 1
    ? `Boosted ${LABEL[top[0]]} weight, ${top[1]} of your ${wins} win${wins === 1 ? "" : "s"} ${top[1] === 1 ? "was" : "were"} ${WIN_DESC[top[0]]}.`
    : `Tuned scoring to your ${wins} win${wins === 1 ? "" : "s"} so far.`;

  return { boost, note };
}

// Evidence quality (spec §2/§3 Layers 2-3): converging + stronger signals raise
// confidence. A company showing BOTH engagement and hiring, several engineers
// from one company, or a fork (cloned your code) over a star (a bookmark) ranks
// higher. HN-only accounts (one hiring evidence) get 0 here, so their scores are
// unchanged; engagement accounts spread by intent even without corroboration.
function evidenceBonus(a: DiscoveredAccount): number {
  const ev = a.evidence ?? [];
  const kinds = new Set(ev.map((e) => e.kind));
  let b = 0;
  if (kinds.has("engagement") && kinds.has("hiring")) b += 8;   // triangulation: engaged AND hiring
  if (ev.some((e) => e.source === "github-forks")) b += 3;      // fork > star intent
  b += Math.min(Math.max(0, ev.length - 1), 3) * 3;            // volume, capped at +9
  return b;
}

// A company that engaged ONLY a competitor's repo (not yours) is an OUTBOUND prospect,
// not a warm account. It must not score in the Act-now band (>=70) or it reads as a
// warm signal it is not. Floored just above ICP-fit, below any real engagement.
const COMPETITOR_FLOOR = 54;

export function scoreAccount(a: DiscoveredAccount, boost: Partial<Record<SignalFamily, number>> = {}): number {
  const w = (fam: SignalFamily) => BASE[fam] * (1 + (boost[fam] ?? 0));

  const ev = a.evidence ?? [];
  const ownEngagement = ev.some((e) => e.kind === "engagement" && !e.source.endsWith(":competitor"));
  const competitorOnly = a.families.includes("engagement") && !ownEngagement;

  // Floor: YOUR engagement (star/fork) > competitor-OSS adopter (outbound) > ICP fit > hiring.
  let s = ownEngagement ? BASE.engagement
    : competitorOnly ? COMPETITOR_FLOOR
    : a.families.includes("fit") ? BASE.fit
    : BASE.hiring;
  s += Math.min(a.matchedKeywords.length, KEYWORD_CAP) * BASE.keyword;
  if (a.remote) s += w("remote");
  if (a.families.includes("senior")) s += w("senior");
  if (a.families.includes("role")) s += BASE.role; // persona fit, constant
  s += evidenceBonus(a);

  return Math.max(1, Math.min(100, Math.round(s)));
}

export function scoreAll(
  accounts: DiscoveredAccount[],
  boost: Partial<Record<SignalFamily, number>>,
): ScoredAccount[] {
  return accounts.map((a) => ({ ...a, score: scoreAccount(a, boost) }));
}

/* ─── The FIT axis + the quadrant ────────────────────────────────────────────────
   Everything above scores SIGNAL (how warm/recent the activity is). Everything below
   scores FIT (how ideal the company is, independent of any activity) and combines the
   two into a tier LABEL. The two scores are never multiplied: a multiply loses the
   distinction between "ideal but quiet" (an outbound target) and "noisy but wrong"
   (deprioritize), which is exactly the split the product needs. Pure + unit-tested. */

// Fit thresholds on the 0-100 rubric score.
export const FIT_STRONG = 60;  // at/above = a real, evidenced need
export const FIT_NONE = 25;    // below = the evidence says they do NOT need it
// Signal thresholds (the long-standing Act-now / Heating-up gates).
export const ACT_SIGNAL = 70;
export const HEAT_SIGNAL = 40;

export type TierKey = "act" | "heating" | "watch";

/**
 * Weighted sum of the rubric dimensions the grader scored, normalised to 0-100.
 * `raw` is dimensionId -> { score, why } as returned by the grader. Dimensions the
 * grader did not score count as 0. Returns the fitScore + the dimensions that actually
 * FIRED (score > 0), strongest first, so a read can cite them instead of boilerplate.
 * Returns fitScore null when the rubric is empty (nothing to score against).
 */
export function scoreRubric(
  raw: Record<string, { score?: number; why?: string } | undefined>,
  rubric: IcpRubric | null | undefined,
): { fitScore: number | null; fired: FiredDimension[] } {
  const dims = rubric?.dimensions ?? [];
  if (!dims.length) return { fitScore: null, fired: [] };

  let earned = 0;
  let possible = 0;
  const fired: FiredDimension[] = [];
  for (const d of dims) {
    const max = Math.max(1, d.max || 1);
    const weight = Math.max(0, d.weight || 0);
    possible += max * weight;
    const got = Math.max(0, Math.min(max, Math.round(raw[d.id]?.score ?? 0)));
    earned += got * weight;
    if (got > 0) fired.push({ id: d.id, label: d.label, score: got, why: (raw[d.id]?.why ?? "").trim() });
  }
  if (possible <= 0) return { fitScore: null, fired: [] };
  fired.sort((a, b) => b.score - a.score);
  return { fitScore: Math.max(0, Math.min(100, Math.round((earned / possible) * 100))), fired };
}

/** Display band derived from the fit score. Undefined when fit is unknown, so an
 *  unknown fit shows no badge rather than a misleading "weak fit". */
export function bandFromFitScore(fitScore: number | null | undefined): FitBand | undefined {
  if (fitScore === null || fitScore === undefined) return undefined;
  return fitScore >= FIT_STRONG ? "strong" : fitScore < FIT_NONE ? "none" : "weak";
}

/** Approximate a fit score from a legacy band (accounts graded before the rubric).
 *  They re-grade on the next scan; this keeps their tier stable until then. */
export function fitScoreFromBand(band?: FitBand | null): number | null {
  if (band === "strong") return 80;
  if (band === "none") return 10;
  if (band === "weak") return 45;
  return null;
}

/**
 * The SIGNAL score for a RESEARCHED account (import / agent) that has no organic GitHub
 * engagement. It is band-INDEPENDENT (fit travels separately in fitScore/fitBand): a
 * detected timing signal warms it to the competitor floor, otherwise it sits at the
 * outbound-fit floor. This replaces the two duplicate `scoreFor` helpers that derived
 * the score FROM the fit band, which double-penalized weak-fit accounts on the next
 * scan (48 -> 29). Shared by import.ts + orchestrate.ts.
 */
export function researchedSignalScore(hasSignal: boolean): number {
  return hasSignal ? COMPETITOR_FLOOR : BASE.fit; // 54 with a dated signal, else 45
}

/**
 * The quadrant -> one tier label. THE single source of the tier across every surface
 * (they used to disagree: some tiered off `score`, some off `conviction`).
 *
 *   high signal + strong fit  -> Act now
 *   high signal + weak fit    -> Heating up   (demoted one step, not erased)
 *   any signal  + no fit      -> Watch        (noise: they will not buy)
 *   mid signal  + any fit     -> Heating up
 *   UNKNOWN fit               -> tier on signal alone, NEVER penalized
 *
 * That last rule matters: fit is unknown whenever the grader failed, the Serper key is
 * missing, or the evidence was thin. Penalizing uncertainty silently buried real
 * accounts (the old code multiplied by 0.6 and capped them under the Act-now gate).
 */
export function tierFor(a: {
  signalScore?: number | null;
  score?: number | null;
  fitScore?: number | null;
  fitBand?: FitBand;
}): TierKey {
  const signal = Math.max(0, a.signalScore ?? a.score ?? 0);
  // No numeric grade (null OR undefined) falls back to the qualitative band: a definite
  // "none" is a real no-fit and must tier to Watch, even when the rubric produced no
  // number (Serper thin, graded pre-rubric). Only a TRULY unknown fit (no score AND no
  // band) stays null and is never penalized (it tiers on signal alone).
  const fit = a.fitScore === undefined || a.fitScore === null ? fitScoreFromBand(a.fitBand) : a.fitScore;

  if (fit !== null && fit < FIT_NONE) return "watch";                 // confirmed no fit = noise
  if (signal >= ACT_SIGNAL) return fit === null || fit >= FIT_STRONG ? "act" : "heating";
  if (signal >= HEAT_SIGNAL) return "heating";
  return "watch";
}
