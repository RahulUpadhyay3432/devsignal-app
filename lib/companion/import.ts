// IMPORT -> VERIFY -> DECIDE (the flagship, all-GTM, the anti-DIY-agent wedge).
//
// Bring ANY prospect list (paste, CSV, or an Apollo / ZoomInfo / CRM export) and run
// it through the honesty engine grounded in the user's OWN fit definition: drop the
// junk (universities / OSS projects / people / generic / no-fit) WITH a cited reason,
// grade real need on the survivors, find the dated timing signal on the best fits, and
// predict conversion from the cross-customer memory. Lead with WHAT WE KILLED.
//
// This is what Claude + Apollo + web search structurally cannot do: verify (they
// hallucinate most on obscure private companies), stay honest (they are most confident
// when wrong), and remember (they are stateless). Every claim here is grounded or absent.
// Reuses the existing engine wholesale; no new intelligence, just orchestration. No em-dashes.

import "server-only";
import { judgeCompanies, type Verdict } from "./validate";
import { qualifyAccounts, type FitVerdict } from "./fit";
import { researchedSignalScore, fitScoreFromBand } from "@/lib/signal/scoring";
import { detectSignal, type DetectedSignal } from "./signal";
import { predictConversion, type Prediction } from "@/lib/signal/outcomes";
import { formatIcpProfile } from "./icp-profile";
import { companyId, resolveCompanyName } from "@/lib/signal/util";
import type { IcpProfile, IcpRubric, FiredDimension, StoredAccount, FitBand, Evidence, SignalFamily } from "@/lib/signal/types";

const MAX_LIST = 60;   // hard cap on companies per import (cost + latency bound)
const FIT_CAP = 24;    // deep, grounded fit-grade this many survivors (2 Serper probes each)
const SIGNAL_CAP = 5;  // detect a dated timing signal on this many best fits (best-effort)

// ─── Killed reason categories (for grouping the receipt) ─────────────────────────

export type KillCategory = "academic" | "oss" | "person" | "generic" | "no-fit" | "not-a-company" | "unverified";

function categorize(reason: string): KillCategory {
  const r = reason.toLowerCase();
  if (/academic|university|school|institute|college/.test(r)) return "academic";
  if (/open.?source|oss|library|\bproject\b|package|framework/.test(r)) return "oss";
  if (/individual|person|freelance|student|a name/.test(r)) return "person";
  if (/generic|placeholder|tagline|bio|blurb/.test(r)) return "generic";
  if (/fit|need|wrong.market|wrong.industry|does not|no data|not data/.test(r)) return "no-fit";
  if (/not a company|not a real company/.test(r)) return "not-a-company";
  return "no-fit";
}

// ─── Result shapes (the verification receipt) ───────────────────────────────────

export interface KilledEntry { name: string; reason: string; category: KillCategory }
export interface UnknownEntry { name: string; reason: string }
export interface VerifiedEntry {
  id: string;
  name: string;
  fitBand: FitBand | null;          // null = verified real, but fit not deep-graded this run
  companyType: string;
  fitReasons: string[];
  signal: { text: string; type: string; date: string; sourceUrl: string } | null; // dated timing, or null
  conversion: Prediction;           // always honest about N + source
}
export interface ImportSummary {
  total: number;
  verifiedCount: number;
  killedCount: number;
  unknownCount: number;
  wasteAvoidedPct: number;          // killed / total, rounded
}
export interface ImportResult {
  verified: VerifiedEntry[];
  killed: KilledEntry[];
  unknown: UnknownEntry[];
  summary: ImportSummary;
  notes: string[];                  // honest operational notes (caps hit, degraded steps)
}

// Live progress for the "show the work" run-panel. Fired on REAL stage transitions with
// REAL counts (never a timer), so the client reflects what the engine is actually doing.
export interface ImportProgress {
  stage: "read" | "verify" | "fit" | "signal" | "predict";
  status: "running" | "done";
  detail?: string;
}

// ─── Pure input parser (paste / CSV / export) — unit-testable ───────────────────

// Strip a raw token to a company-ish name. Handles bare names, domains, and URLs.
function cleanToken(raw: string): string {
  let s = (raw || "").trim().replace(/^["']|["']$/g, "").trim();
  if (!s) return "";
  // URL or domain -> the registrable name (coinbase.com -> Coinbase, https://www.stripe.com/x -> Stripe).
  const domainMatch = s.match(/^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+)\.[a-z.]{2,}(?:\/.*)?$/i);
  if (domainMatch && !/\s/.test(s)) {
    const root = domainMatch[1];
    return root.charAt(0).toUpperCase() + root.slice(1);
  }
  return resolveCompanyName(s) ?? s;
}

const HEADER_WORD = /^(company|companies|name|account|accounts|domain|website|organization|organisation)$/i;

/**
 * Parse a pasted/CSV/exported list into unique company names. Pure + deterministic.
 * One entry per line (first CSV column when comma-separated columns are present), or a
 * single comma-separated line. Skips an obvious header row. Deduped by companyId, capped.
 */
export function parseImportList(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  let lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // Single comma-separated line with no newlines -> treat each value as an entry.
  if (lines.length === 1 && lines[0].includes(",")) {
    lines = lines[0].split(",").map((l) => l.trim()).filter(Boolean);
  } else {
    // Multi-column CSV -> take the first column of each row.
    lines = lines.map((l) => (l.includes(",") ? l.split(",")[0].trim() : l)).filter(Boolean);
  }
  // Drop an obvious header row.
  if (lines.length && HEADER_WORD.test(lines[0])) lines = lines.slice(1);

  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of lines) {
    const name = cleanToken(line);
    if (!name || name.length < 2 || name.length > 80) continue;
    const id = companyId(name);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(name);
    if (out.length >= MAX_LIST) break;
  }
  return out;
}

// ─── The pipeline ───────────────────────────────────────────────────────────────

const bucketFor = (band: FitBand | null): "low" | "mid" | "high" =>
  band === "strong" ? "high" : band === "weak" ? "mid" : "low";

/**
 * Run the import pipeline: verify -> fit -> signal -> predict. Returns the receipt
 * (killed / verified / unknown, honest about everything) plus the StoredAccounts to
 * persist so the workspace remembers and the outcome loop can learn from them later.
 * Every step is best-effort and safe-degrades; nothing is fabricated.
 */
export async function runImport(opts: {
  names: string[];
  icpProfile: IcpProfile | null;
  icpRubric?: IcpRubric | null;
  userTool: string;
  icpDescription: string;
  segment: string;
  serperKey?: string;
  onProgress?: (ev: ImportProgress) => void;
}): Promise<{ result: ImportResult; accounts: StoredAccount[] }> {
  const report = opts.onProgress ?? (() => {});
  const names = opts.names.slice(0, MAX_LIST);
  const total = names.length;
  const notes: string[] = [];
  if (!total) {
    return { result: { verified: [], killed: [], unknown: [], summary: { total: 0, verifiedCount: 0, killedCount: 0, unknownCount: 0, wasteAvoidedPct: 0 }, notes }, accounts: [] };
  }
  report({ stage: "read", status: "done", detail: `${total} ${total === 1 ? "company" : "companies"}` });

  const profileStr = formatIcpProfile(opts.icpProfile);

  // ── STEP 1: VERIFY (one batched LLM call) ──
  // Verify only answers "is this a REAL company?" and drops the junk (universities,
  // OSS projects, people, generic words). It deliberately does NOT reject a real
  // company for fit here (requireFit:false) - a category-literal prose judgment would
  // wrongly kill real buyers like Coinbase/Stripe. The grounded, need-based qualifyFit
  // (Step 2) is what decides fit, on real evidence.
  report({ stage: "verify", status: "running" });
  let verdicts: Verdict[] = [];
  try {
    verdicts = await judgeCompanies(
      names.map((name) => ({ name })),
      { userTool: opts.userTool, icp: opts.icpDescription, requireFit: false, profile: profileStr },
    );
  } catch {
    // If the verifier is entirely unavailable, be honest: nothing is claimed.
    notes.push("The verifier was unavailable, so nothing could be checked this run. Try again shortly.");
    report({ stage: "verify", status: "done", detail: "verifier unavailable" });
    return { result: { verified: [], killed: [], unknown: names.map((n) => ({ name: n, reason: "verifier unavailable" })), summary: { total, verifiedCount: 0, killedCount: 0, unknownCount: names.length, wasteAvoidedPct: 0 }, notes }, accounts: [] };
  }

  const killed: KilledEntry[] = [];
  const unknown: UnknownEntry[] = [];
  const validNames: string[] = [];
  for (const v of verdicts) {
    if (v.status === "invalid") killed.push({ name: v.name, reason: v.reason, category: categorize(v.reason) });
    else if (v.status === "unknown") unknown.push({ name: v.name, reason: v.reason });
    else validNames.push(v.name);
  }
  const verifyKilled = killed.length;
  report({ stage: "verify", status: "done", detail: `${validNames.length} real, ${verifyKilled} dropped` });

  // ── STEP 2: FIT (deep, grounded, on the survivors; a confirmed no-fit joins killed) ──
  report({ stage: "fit", status: "running" });
  let fitById: Record<string, FitVerdict> = {};
  if (validNames.length) {
    if (validNames.length > FIT_CAP) notes.push(`Deep fit-graded the first ${FIT_CAP} of ${validNames.length} verified companies this run (cost bound). The rest are verified real, grade the rest with another pass.`);
    try {
      fitById = await qualifyAccounts(
        validNames.map((name) => ({ id: companyId(name), name })),
        opts.icpProfile, opts.serperKey, FIT_CAP, opts.icpRubric,
      );
    } catch {
      notes.push("Fit grading degraded this run; companies are verified real but not fit-graded.");
    }
  }

  interface Survivor { name: string; id: string; band: FitBand | null; fitScore: number | null; fired: FiredDimension[]; companyType: string; reasons: string[] }
  const survivors: Survivor[] = [];
  for (const name of validNames) {
    const id = companyId(name);
    const fv = fitById[id];
    if (fv && fv.band === "none") {
      // The deeper, evidence-grounded check overrides the prose verify: no real need.
      killed.push({ name, reason: fv.reasons[0] || "no real need for the product", category: "no-fit" });
      continue;
    }
    survivors.push({ name, id, band: fv?.band ?? null, fitScore: fv?.fitScore ?? null, fired: fv?.fired ?? [], companyType: fv?.companyType ?? "", reasons: fv?.reasons ?? [] });
  }
  const noFitDropped = killed.length - verifyKilled;
  const strongN = survivors.filter((s) => s.band === "strong").length;
  report({ stage: "fit", status: "done", detail: `${survivors.length} with real need${strongN ? `, ${strongN} strong` : ""}${noFitDropped ? `, ${noFitDropped} no fit` : ""}` });

  // ── STEP 3: SIGNAL (dated timing, best-effort, on the best fits only) ──
  report({ stage: "signal", status: "running" });
  const signalTargets = survivors
    .filter((s) => s.band === "strong" || s.band === "weak")
    .slice(0, SIGNAL_CAP);
  const signalByName: Record<string, DetectedSignal> = {};
  if (signalTargets.length && opts.serperKey) {
    const settled = await Promise.allSettled(
      signalTargets.map((s) => detectSignal(s.name, opts.userTool, opts.serperKey)),
    );
    settled.forEach((r, i) => {
      if (r.status === "fulfilled" && r.value.found) signalByName[signalTargets[i].name] = r.value;
    });
  }
  const signalsFound = Object.keys(signalByName).length;
  report({ stage: "signal", status: "done", detail: signalsFound ? `${signalsFound} dated signal${signalsFound === 1 ? "" : "s"}` : "none found" });

  // ── STEP 4: PREDICT (conversion likelihood from the cross-customer memory) ──
  report({ stage: "predict", status: "running" });
  const verified: VerifiedEntry[] = [];
  const accounts: StoredAccount[] = [];
  const now = new Date().toISOString();

  for (const s of survivors) {
    const sig = signalByName[s.name];
    const facetKinds = ["fit", ...(sig ? ["trigger"] : [])];
    let conversion: Prediction;
    try {
      conversion = await predictConversion({
        segment: opts.segment, fitBand: s.band ?? "unknown", facetKinds, convictionBucket: bucketFor(s.band),
      });
    } catch {
      conversion = { likelihood: "unknown", conversionRate: null, basedOnN: 0, source: "heuristic", basis: "Conversion memory unavailable this run." };
    }

    verified.push({
      id: s.id, name: s.name, fitBand: s.band, companyType: s.companyType, fitReasons: s.reasons,
      signal: sig ? { text: sig.signal, type: sig.signalType || "", date: sig.date, sourceUrl: sig.sourceUrl } : null,
      conversion,
    });

    // Build a StoredAccount so the workspace remembers it and the outcome loop can learn.
    const evidence: Evidence[] = [{
      source: "import", kind: "fit", label: "imported, verified",
      detail: s.reasons[0] || "verified as a real, fitting company",
      postingId: `import:${s.id}`, matchedKeywords: [], at: now,
    }];
    if (sig) {
      evidence.push({
        source: "detect-signal", kind: "trigger", label: sig.signalType || "signal",
        detail: sig.signal, url: sig.sourceUrl || undefined,
        postingId: `sig:${s.id}`, matchedKeywords: [], at: sig.date || now,
      });
    }
    const families: SignalFamily[] = ["fit"];
    // Orthogonal axes: SIGNAL is band-independent (no organic engagement), FIT travels
    // in fitScore/fitBand. No multiply, so no double-penalty on the next scan.
    const score = researchedSignalScore(!!sig);
    accounts.push({
      id: s.id, name: s.name, source: "import", tier: "new", status: "new",
      // Honest provenance downstream: a grounded fit reason, or a clearly-labelled
      // "not graded" note (never boilerplate that reads like an analytical finding).
      summary: s.reasons[0] || "Verified as a real company; need not graded this run.",
      evidence, score, signalScore: score,
      signals: ["import", ...(sig ? [sig.signalType || "signal"] : [])],
      families, matchedKeywords: [],
      postingId: `import:${s.id}`, firstSeenAt: now, lastSeenAt: now,
      fitScore: s.fitScore ?? fitScoreFromBand(s.band), fitDimensions: s.fired, fitBand: s.band ?? undefined, fitReasons: s.reasons, fitAt: s.band ? now : undefined,
    });
  }
  report({ stage: "predict", status: "done", detail: `${verified.length} verified buyer${verified.length === 1 ? "" : "s"}` });

  const killedCount = killed.length;
  const summary: ImportSummary = {
    total, verifiedCount: verified.length, killedCount, unknownCount: unknown.length,
    wasteAvoidedPct: total ? Math.round((killedCount / total) * 100) : 0,
  };

  return { result: { verified, killed, unknown, summary, notes }, accounts };
}

/**
 * Merge imported accounts into memory (mutation on the passed mem; call inside
 * mutateMemory). Never downgrades a status the user set; refreshes fit + evidence on a
 * company already tracked. Returns the count added (new) vs merged (existing).
 */
export function persistImported(mem: import("@/lib/signal/types").SignalMemory, accounts: StoredAccount[]): { added: number; merged: number } {
  let added = 0, merged = 0;
  for (const a of accounts) {
    const existing = mem.accounts[a.id];
    if (existing) {
      // Keep the user's status + first-seen; refresh the fit + import evidence.
      existing.fitBand = a.fitBand ?? existing.fitBand;
      existing.fitReasons = a.fitReasons?.length ? a.fitReasons : existing.fitReasons;
      existing.fitAt = a.fitAt ?? existing.fitAt;
      existing.lastSeenAt = a.lastSeenAt;
      // Merge any new import/signal evidence (dedupe by postingId).
      const seen = new Set((existing.evidence ?? []).map((e) => e.postingId));
      for (const e of a.evidence) if (!seen.has(e.postingId)) existing.evidence.push(e);
      if (!existing.families.includes("fit")) existing.families = [...existing.families, "fit"];
      merged++;
    } else {
      mem.accounts[a.id] = a;
      added++;
    }
  }
  return { added, merged };
}
