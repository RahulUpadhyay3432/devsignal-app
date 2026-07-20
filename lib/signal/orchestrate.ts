// The grounded GTM-job agent (the honesty-safe agentic layer). A job is a DETERMINISTIC
// pipeline over the existing VERIFIED engine tools (verify / fit / signal / analyst /
// predict), streamed as a visible multi-step run with a receipted result. The LLM only
// PLANS which job to run (see plan-job.ts); the grounded tools do the work; every claim
// stays cited, dated, and verified, or is honestly absent. This generalizes runImport;
// it adds NO new intelligence, only orchestration. No em-dashes.

import "server-only";
import { judgeCompanies } from "@/lib/companion/validate";
import { qualifyFit } from "@/lib/companion/fit";
import { researchedSignalScore, fitScoreFromBand } from "@/lib/signal/scoring";
import { detectSignal, type DetectedSignal } from "@/lib/companion/signal";
import { generateAnalystTake, type AnalystPoint, type Precedent } from "@/lib/companion/analyst";
import { predictConversion, type Prediction } from "@/lib/signal/outcomes";
import { formatIcpProfile } from "@/lib/companion/icp-profile";
import { formatFunding, formatPlaybook } from "@/lib/signal/context-format";
import { retrieveCaseStudies } from "@/lib/knowledge/retrieve";
import { generatePositioning, type PositioningAngle } from "@/lib/companion/positioning";
import { discoverAll } from "@/lib/signal/sources";
import { pickFunnelAccounts } from "@/lib/companion/accounts";
import { companyId } from "@/lib/signal/util";
import {
  runImport, parseImportList,
  type ImportResult, type KilledEntry, type UnknownEntry, type ImportSummary, type KillCategory,
} from "@/lib/companion/import";
import type { IcpProfile, IcpRubric, StoredAccount, FitBand, Evidence, SignalMemory, SignalFamily, ICP } from "@/lib/signal/types";

// ─── Receipt shapes (every field grounded-or-null) ───────────────────────────────

export interface JobStep { key: string; label: string }
export interface JobProgress { stage: string; status: "running" | "done"; detail?: string }
export type OnJobProgress = (ev: JobProgress) => void;

export interface JobItemReceipt {
  id: string;
  name: string;
  verify?: { status: "valid" | "invalid" | "unknown"; reason: string };
  fit?: { band: FitBand | null; companyType: string; reasons: string[] };
  signal?: { text: string; type: string; date: string; sourceUrl: string } | null;
  analyst?: { points: AnalystPoint[]; precedent: Precedent | null } | null;
  conversion?: Prediction;
}

export interface JobResult {
  templateId: string;
  headline: string;                 // deterministic from the receipt (never a fabricated claim)
  items: JobItemReceipt[];          // verified / researched results
  killed: KilledEntry[];            // dropped WITH a cited reason
  unknown: UnknownEntry[];          // honestly could-not-verify
  summary?: ImportSummary;          // present for list-shaped jobs
  advice?: { competitor?: string; angles?: PositioningAngle[] }; // present for advice jobs (position-vs-competitor)
  notes: string[];                  // honest operational notes (caps hit, degraded steps)
  persistedCount?: number;          // filled by the route after persist
}

export interface JobContext {
  userId: string;
  mem: SignalMemory;
  userTool: string;
  icpProfile: IcpProfile | null;
  icpRubric?: IcpRubric | null;
  icpDescription: string;
  segment: string;
  serperKey?: string;
}

export interface JobTemplate {
  id: string;
  label: string;                    // short chip label ("Vet & rank a list")
  description: string;              // one line for the chip + the plan card
  chipIcon: string;                 // phosphor icon key
  steps: JobStep[];                 // the run-panel steps (static labels)
  // Normalise raw planner params into what run() needs; throw a friendly error on bad input.
  parse: (raw: Record<string, unknown>) => Record<string, unknown>;
  run: (params: Record<string, unknown>, ctx: JobContext, onProgress: OnJobProgress) => Promise<{ result: JobResult; accounts: StoredAccount[] }>;
}

// Metadata the planner + the UI both read, so a new template appears everywhere at once.
export interface TemplateMeta { id: string; label: string; description: string; chipIcon: string; when: string; params: string[] }

// ─── Shared helpers (local copies so import.ts stays untouched in this slice) ─────

const bucketFor = (band: FitBand | null): "low" | "mid" | "high" =>
  band === "strong" ? "high" : band === "weak" ? "mid" : "low";
function categorize(reason: string): KillCategory {
  const r = (reason || "").toLowerCase();
  if (/academic|university|school|institute|college/.test(r)) return "academic";
  if (/open.?source|oss|library|\bproject\b|package|framework/.test(r)) return "oss";
  if (/individual|person|freelance|student|a name/.test(r)) return "person";
  if (/generic|placeholder|tagline|bio|blurb/.test(r)) return "generic";
  if (/not a company|not a real company/.test(r)) return "not-a-company";
  return "no-fit";
}

// Build a StoredAccount from a researched company so the workspace remembers it and the
// outcome loop can learn (mirrors the account block in runImport, honest provenance).
function storedAccount(name: string, band: FitBand | null, reasons: string[], sig: DetectedSignal | null, now: string): StoredAccount {
  const id = companyId(name);
  const evidence: Evidence[] = [{
    source: "agent", kind: "fit", label: "researched, verified",
    detail: reasons[0] || "verified as a real, fitting company",
    postingId: `agent:${id}`, matchedKeywords: [], at: now,
  }];
  if (sig && sig.found) {
    evidence.push({
      source: "detect-signal", kind: "trigger", label: sig.signalType || "signal",
      detail: sig.signal, url: sig.sourceUrl || undefined,
      postingId: `sig:${id}`, matchedKeywords: [], at: sig.date || now,
    });
  }
  const families: SignalFamily[] = ["fit"];
  // Orthogonal axes: band-independent SIGNAL, fit in fitScore/fitBand (no double-penalty).
  const score = researchedSignalScore(!!(sig && sig.found));
  return {
    id, name, source: "import", tier: "new", status: "new",
    summary: reasons[0] || "Verified as a real company; need not graded this run.",
    evidence, score, signalScore: score,
    signals: ["agent", ...(sig && sig.found ? [sig.signalType || "signal"] : [])],
    families, matchedKeywords: [],
    postingId: `agent:${id}`, firstSeenAt: now, lastSeenAt: now,
    fitScore: fitScoreFromBand(band), fitBand: band ?? undefined, fitReasons: reasons, fitAt: band ? now : undefined,
  };
}

function emptyResult(templateId: string, headline: string, notes: string[] = []): { result: JobResult; accounts: StoredAccount[] } {
  return { result: { templateId, headline, items: [], killed: [], unknown: [], notes }, accounts: [] };
}

// ─── T1: vet-and-rank (a thin adapter over the shipped runImport, zero risk) ──────

const vetAndRank: JobTemplate = {
  id: "vet-and-rank",
  label: "Vet & rank a list",
  description: "Paste companies (or a CSV export). Drop the junk, grade real need, date the timing, rank by buying signal.",
  chipIcon: "ph-shield-check",
  steps: [
    { key: "read", label: "Reading your list" },
    { key: "verify", label: "Verifying each is a real company" },
    { key: "fit", label: "Grading real need against your fit" },
    { key: "signal", label: "Finding the dated timing signal" },
    { key: "predict", label: "Predicting conversion from memory" },
  ],
  parse: (raw) => {
    const names = Array.isArray(raw.names) ? raw.names.map((n) => String(n).trim()).filter(Boolean) : parseImportList(String(raw.list ?? ""));
    if (!names.length) throw new Error("Paste a list of companies (names, domains, or a CSV export) to vet.");
    return { names };
  },
  run: async (params, ctx, onProgress) => {
    const names = params.names as string[];
    const { result: imp, accounts } = await runImport({
      names, icpProfile: ctx.icpProfile, icpRubric: ctx.icpRubric, userTool: ctx.userTool,
      icpDescription: ctx.icpDescription, segment: ctx.segment, serperKey: ctx.serperKey,
      onProgress: (ev) => onProgress(ev), // ImportProgress stage keys match this template's steps
    });
    return { result: fromImport(imp), accounts };
  },
};

// Map the import receipt into the generic job receipt (same data, shared UI).
function fromImport(imp: ImportResult): JobResult {
  const items: JobItemReceipt[] = imp.verified.map((v) => ({
    id: v.id, name: v.name,
    verify: { status: "valid", reason: "verified real" },
    fit: { band: v.fitBand, companyType: v.companyType, reasons: v.fitReasons },
    signal: v.signal, conversion: v.conversion,
  }));
  const s = imp.summary;
  const headline = `${s.verifiedCount} of ${s.total} are real, fitting buyers`
    + (s.killedCount ? `. Filtered out ${s.killedCount} (${s.wasteAvoidedPct}% waste avoided).` : ".");
  return { templateId: "vet-and-rank", headline, items, killed: imp.killed, unknown: imp.unknown, summary: imp.summary, notes: imp.notes };
}

// ─── T2: deep-research-account (verify -> fit -> signal -> analyst -> predict) ────

const deepResearch: JobTemplate = {
  id: "deep-research-account",
  label: "Deep-research an account",
  description: "One company: is it real, does it need you, is there a dated timing signal, the analyst take with a precedent, and the honest conversion odds.",
  chipIcon: "ph-magnifying-glass",
  steps: [
    { key: "verify", label: "Verifying it is a real company" },
    { key: "fit", label: "Grading real need against your fit" },
    { key: "signal", label: "Finding the dated timing signal" },
    { key: "analyze", label: "Writing the analyst take + precedent" },
    { key: "predict", label: "Predicting conversion from memory" },
  ],
  parse: (raw) => {
    const name = String(raw.name ?? raw.company ?? "").trim();
    if (!name) throw new Error("Name the company you want researched.");
    return { name };
  },
  run: async (params, ctx, onProgress) => {
    const name = params.name as string;
    const profileStr = formatIcpProfile(ctx.icpProfile);
    const now = new Date().toISOString();

    // STEP verify: a hallucinated / junk name is killed here with a cited reason.
    onProgress({ stage: "verify", status: "running" });
    let verify: JobItemReceipt["verify"];
    try {
      const vs = await judgeCompanies([{ name }], { userTool: ctx.userTool, icp: ctx.icpDescription, requireFit: false, profile: profileStr });
      const v = vs[0];
      verify = v ? { status: v.status, reason: v.reason } : { status: "unknown", reason: "not judged" };
    } catch {
      verify = { status: "unknown", reason: "verifier unavailable" };
    }
    if (verify.status === "invalid") {
      onProgress({ stage: "verify", status: "done", detail: "not a real prospect" });
      return { result: { templateId: "deep-research-account", headline: `${name} is not a real prospect`, items: [], killed: [{ name, reason: verify.reason, category: categorize(verify.reason) }], unknown: [], notes: [] }, accounts: [] };
    }
    if (verify.status === "unknown") {
      onProgress({ stage: "verify", status: "done", detail: "could not verify" });
      return { result: { templateId: "deep-research-account", headline: `Could not verify ${name} this run`, items: [], killed: [], unknown: [{ name, reason: verify.reason }], notes: ["Verification degraded this run. Try again shortly."] }, accounts: [] };
    }
    onProgress({ stage: "verify", status: "done", detail: "real company" });

    // STEP fit: grounded need on real evidence.
    onProgress({ stage: "fit", status: "running" });
    let fit: JobItemReceipt["fit"];
    try {
      const fv = await qualifyFit({ name, ownProfile: ctx.icpProfile, rubric: ctx.icpRubric, serperKey: ctx.serperKey });
      fit = { band: fv.band ?? null, companyType: fv.companyType, reasons: fv.reasons };
    } catch { fit = undefined; }
    onProgress({ stage: "fit", status: "done", detail: fit ? `${fit.band} fit` : "not graded" });

    // STEP signal: the ONE dated, source-linked timing signal, or honest none.
    onProgress({ stage: "signal", status: "running" });
    let sig: DetectedSignal | null = null;
    try { const d = await detectSignal(name, ctx.userTool, ctx.serperKey); sig = d.found ? d : null; } catch { sig = null; }
    onProgress({ stage: "signal", status: "done", detail: sig ? "dated signal found" : "none found" });

    // STEP analyze: a precedent-grounded analyst take (best-effort; hides if empty).
    onProgress({ stage: "analyze", status: "running" });
    const cases = await retrieveCaseStudies(`${ctx.userTool} ${name} ${fit?.companyType ?? ""} ${(fit?.reasons ?? []).join(" ")}`, { k: 3 }).catch(() => []);
    const groundedSignal = sig ? sig.signal : (fit?.reasons?.[0] || `${name} is a fit for ${ctx.userTool}`);
    let analyst: JobItemReceipt["analyst"] = null;
    try {
      const take = await generateAnalystTake({
        userTool: ctx.userTool, userStage: formatFunding(ctx.mem.funding), company: name,
        signal: groundedSignal, theirStage: "",
        recentActivity: sig ? sig.signal : "", activityDate: sig?.date ?? "", cases,
      });
      analyst = take.points.length ? take : null;
    } catch { analyst = null; }
    onProgress({ stage: "analyze", status: "done", detail: analyst ? "analyst take ready" : "read assembled" });

    // STEP predict: honest conversion odds (always basedOnN + source + basis).
    onProgress({ stage: "predict", status: "running" });
    let conversion: Prediction;
    try {
      conversion = await predictConversion({ segment: ctx.segment, fitBand: fit?.band ?? "unknown", facetKinds: ["fit", ...(sig ? ["trigger"] : [])], convictionBucket: bucketFor(fit?.band ?? null) });
    } catch {
      conversion = { likelihood: "unknown", conversionRate: null, basedOnN: 0, source: "heuristic", basis: "Conversion memory unavailable this run." };
    }
    onProgress({ stage: "predict", status: "done", detail: `${conversion.likelihood} likelihood` });

    const id = companyId(name);
    const item: JobItemReceipt = { id, name, verify: { status: "valid", reason: "verified real" }, fit, signal: sig ? { text: sig.signal, type: sig.signalType || "", date: sig.date, sourceUrl: sig.sourceUrl } : null, analyst, conversion };
    const account = storedAccount(name, fit?.band ?? null, fit?.reasons ?? [], sig, now);
    const headline = `${name}: ${fit?.band ?? "verified"} fit${sig ? ", live timing signal" : ""}`;
    return { result: { templateId: "deep-research-account", headline, items: [item], killed: [], unknown: [], notes: [] }, accounts: [account] };
  },
};

// ─── T3: find-verify-buyers (discover from public signals, then the vet pipeline) ─

const findBuyers: JobTemplate = {
  id: "find-verify-buyers",
  label: "Find + verify buyers",
  description: "Discover companies that fit your product from public signals, then verify each, grade real need, date the timing, and rank.",
  chipIcon: "ph-users-three",
  steps: [
    { key: "discover", label: "Discovering buyers from public signals" },
    { key: "read", label: "Reading the candidates" },
    { key: "verify", label: "Verifying each is a real company" },
    { key: "fit", label: "Grading real need against your fit" },
    { key: "signal", label: "Finding the dated timing signal" },
    { key: "predict", label: "Predicting conversion from memory" },
  ],
  parse: () => ({}),
  run: async (_params, ctx, onProgress) => {
    onProgress({ stage: "discover", status: "running" });
    const repo = ctx.mem.baseline?.readResult?.repo?.fullName || "";
    const icp: ICP = ctx.mem.icp ?? {
      description: ctx.icpDescription,
      keywords: ctx.icpProfile?.searchSeeds ?? [],
      repo: /\S+\/\S+/.test(repo) ? repo : undefined,
      updatedAt: new Date().toISOString(),
    };
    let discovered: { name: string }[] = [];
    try {
      const existingIds = new Set(Object.keys(ctx.mem.accounts));
      const r = await discoverAll(icp, { customers: ctx.mem.customers ?? [], existingIds, profile: ctx.icpProfile });
      discovered = r.accounts;
    } catch { /* discovery is best-effort */ }
    onProgress({ stage: "discover", status: "done", detail: `${discovered.length} candidate${discovered.length === 1 ? "" : "s"}` });
    if (!discovered.length) {
      return emptyResult("find-verify-buyers", "No new buyers surfaced from public signals this run.", ["Discovery found nothing new. Add competitors or customers in Settings to widen it, or try again later."]);
    }
    const names = discovered.slice(0, 20).map((a) => a.name);
    const { result: imp, accounts } = await runImport({
      names, icpProfile: ctx.icpProfile, icpRubric: ctx.icpRubric, userTool: ctx.userTool,
      icpDescription: ctx.icpDescription, segment: ctx.segment, serperKey: ctx.serperKey,
      onProgress: (ev) => onProgress(ev),
    });
    const res = fromImport(imp);
    res.templateId = "find-verify-buyers";
    res.notes = [`Discovered ${discovered.length} candidate${discovered.length === 1 ? "" : "s"} from public signals; verified + graded the top ${names.length}.`, ...res.notes];
    return { result: res, accounts };
  },
};

// ─── T5: reverify-list (freshness pass over the tracked accounts) ─────────────────

const reverifyList: JobTemplate = {
  id: "reverify-list",
  label: "Re-verify my list",
  description: "A freshness pass over your tracked accounts: re-grade real need, refresh the timing signal, and update the conversion odds.",
  chipIcon: "ph-arrows-clockwise",
  steps: [
    { key: "read", label: "Reading your tracked accounts" },
    { key: "verify", label: "Re-checking each is a real company" },
    { key: "fit", label: "Re-grading real need against your fit" },
    { key: "signal", label: "Refreshing the dated timing signal" },
    { key: "predict", label: "Updating conversion from memory" },
  ],
  parse: () => ({}),
  run: async (_params, ctx, onProgress) => {
    const names = pickFunnelAccounts(ctx.mem, 20).map((a) => a.name);
    if (!names.length) {
      return emptyResult("reverify-list", "No tracked accounts to re-verify yet.", ["Run a scan or vet a list first, then come back to refresh it."]);
    }
    const { result: imp, accounts } = await runImport({
      names, icpProfile: ctx.icpProfile, icpRubric: ctx.icpRubric, userTool: ctx.userTool,
      icpDescription: ctx.icpDescription, segment: ctx.segment, serperKey: ctx.serperKey,
      onProgress: (ev) => onProgress(ev),
    });
    const res = fromImport(imp);
    res.templateId = "reverify-list";
    return { result: res, accounts };
  },
};

// ─── T4: position-vs-competitor (advice, not accounts) ───────────────────────────

const positionVs: JobTemplate = {
  id: "position-vs-competitor",
  label: "Position vs a competitor",
  description: "How to position your product against a named competitor: the sharpest, honest angles grounded in your own stage + playbook.",
  chipIcon: "ph-strategy",
  steps: [{ key: "position", label: "Building your positioning angles" }],
  parse: (raw) => {
    const competitor = String(raw.competitor ?? raw.name ?? "").trim();
    if (!competitor) throw new Error("Name the competitor to position against.");
    return { competitor };
  },
  run: async (params, ctx, onProgress) => {
    const competitor = params.competitor as string;
    onProgress({ stage: "position", status: "running" });
    const context = [formatFunding(ctx.mem.funding), formatPlaybook(ctx.mem.playbook)].filter(Boolean).join("\n");
    let angles: PositioningAngle[] = [];
    try { angles = await generatePositioning(ctx.userTool, competitor, context); } catch { angles = []; }
    onProgress({ stage: "position", status: "done", detail: angles.length ? `${angles.length} angle${angles.length === 1 ? "" : "s"}` : "none found" });
    const headline = angles.length ? `How to position ${ctx.userTool} vs ${competitor}` : `No positioning angles for ${competitor} this run`;
    return {
      result: {
        templateId: "position-vs-competitor", headline, items: [], killed: [], unknown: [],
        advice: { competitor, angles },
        notes: angles.length ? [] : ["Positioning degraded this run; try again shortly."],
      },
      accounts: [],
    };
  },
};

// ─── Registry + dispatcher ───────────────────────────────────────────────────────

export const TEMPLATES: Record<string, JobTemplate> = {
  [vetAndRank.id]: vetAndRank,
  [deepResearch.id]: deepResearch,
  [findBuyers.id]: findBuyers,
  [reverifyList.id]: reverifyList,
  [positionVs.id]: positionVs,
};

// The planner + UI read this (id, when-to-pick, params) so a new template shows everywhere.
export const TEMPLATE_META: TemplateMeta[] = [
  { id: "vet-and-rank", label: "Vet & rank a list", description: vetAndRank.description, chipIcon: vetAndRank.chipIcon, when: "the user pasted or named MORE THAN ONE company, or a CSV/export, to check or rank", params: ["names or a raw pasted list"] },
  { id: "deep-research-account", label: "Deep-research an account", description: deepResearch.description, chipIcon: deepResearch.chipIcon, when: "the user wants to research / dig into / deep-dive ONE named company", params: ["name (the one company)"] },
  { id: "find-verify-buyers", label: "Find + verify buyers", description: findBuyers.description, chipIcon: findBuyers.chipIcon, when: "the user wants to FIND / discover / source NEW buyers or prospects (no company named)", params: ["(none)"] },
  { id: "reverify-list", label: "Re-verify my list", description: reverifyList.description, chipIcon: reverifyList.chipIcon, when: "the user wants to re-verify / refresh / re-grade their EXISTING tracked accounts", params: ["(none)"] },
  { id: "position-vs-competitor", label: "Position vs a competitor", description: positionVs.description, chipIcon: positionVs.chipIcon, when: "the user wants to position / pitch / compete AGAINST a named competitor", params: ["competitor (the rival's name)"] },
];

export function getTemplate(id: string): JobTemplate | null {
  return TEMPLATES[id] ?? null;
}

/**
 * Run a job template by id. Validates params via the template's parse(), then runs its
 * grounded pipeline, streaming real stage progress. Every step is best-effort and
 * safe-degrades; nothing is fabricated. Returns the receipt + accounts to persist.
 */
export async function runJob(
  templateId: string,
  rawParams: Record<string, unknown>,
  ctx: JobContext,
  onProgress: OnJobProgress,
): Promise<{ result: JobResult; accounts: StoredAccount[] }> {
  const t = TEMPLATES[templateId];
  if (!t) return emptyResult(templateId, "That job is not available.", [`Unknown job "${templateId}".`]);
  let params: Record<string, unknown>;
  try { params = t.parse(rawParams); }
  catch (e) { return emptyResult(templateId, "Could not start the job.", [e instanceof Error ? e.message : "Invalid input."]); }
  return t.run(params, ctx, onProgress);
}
