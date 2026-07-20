// FIT qualifier — the axis that asks "does this company actually NEED the product?",
// independent of any engagement signal. Grounded + organic (free public evidence: a
// bounded Serper probe + any account evidence we already hold), scored against the
// user's OWN weighted rubric (lib/companion/icp-rubric) so the read can cite WHICH
// dimensions fired instead of a boilerplate sentence. Graded sibling of
// lib/companion/validate.ts judgeCompanies.
//
// HONESTY: fit is UNKNOWN (fitScore null) whenever we could not judge (no evidence, no
// Serper key, an LLM failure). Unknown never penalizes an account. Only real evidence
// that nothing fires produces a "none". Fit is NEVER multiplied into the signal score:
// the two axes stay orthogonal and the tier comes from the quadrant (scoring.tierFor).
// The reasoning call inherits the central DATA_GUARDRAIL via the router. No em-dashes.

import "server-only";
import { route, GTM_PERSONA } from "@/lib/llm-router";
import { UNTRUSTED_GUARD, fenceUntrusted } from "@/lib/llm-guard";
import { extractFirstJsonObject } from "./signal";
import { serperSearch } from "@/lib/providers/serper";
import { withCache, cacheKey, TTL } from "@/lib/cache";
import { formatIcpProfile } from "./icp-profile";
import { formatRubric } from "./icp-rubric";
import { scoreRubric, bandFromFitScore, fitScoreFromBand } from "@/lib/signal/scoring";
import { looksLikeJunkCompany, isAcademicOrInstitution } from "@/lib/signal/util";
import type { IcpProfile, IcpRubric, FitBand, FiredDimension, SignalMemory } from "@/lib/signal/types";

export type { FitBand };
export type DataIntensity = "high" | "medium" | "low" | "unknown";

export interface FitVerdict {
  fitScore: number | null;   // 0-100 weighted rubric score. null = genuinely unknown
  band?: FitBand;            // DERIVED from fitScore; absent when unknown (no misleading badge)
  fired: FiredDimension[];   // which rubric dimensions fired, and why (empty on the legacy path)
  companyType: string;       // "API testing tool", "consumer fintech app"
  dataIntensity: DataIntensity;
  reasons: string[];         // short, cited reasons (derived from `fired` when a rubric ran)
}

// Could not judge. Never penalized: an unknown fit tiers on signal alone.
const UNKNOWN: FitVerdict = { fitScore: null, fired: [], companyType: "", dataIntensity: "unknown", reasons: [] };
const clean = (s: unknown): string => (typeof s === "string" ? s.trim().replace(/\s*[—–]\s*/g, ", ") : "");

// Free public evidence about a company's data-need: two bounded Serper probes (their
// stack / data-roles + what they are / their scale), cached per company.
async function gatherFitEvidence(name: string, serperKey?: string): Promise<string> {
  if (!serperKey) return "";
  return withCache<string>(cacheKey("fit-evidence", "v1", name.toLowerCase()), TTL.SERPER, async () => {
    const queries = [
      `"${name}" (engineering OR "data engineer" OR "data platform" OR Kafka OR Snowflake OR Postgres OR "data pipeline" OR analytics OR warehouse)`,
      `"${name}" company what they do (users OR customers OR scale OR platform OR funding)`,
    ];
    const blobs: string[] = [];
    await Promise.allSettled(
      queries.map(async (q) => {
        const r = await serperSearch(q, serperKey, { num: 5 }).catch(() => null);
        if (r?.answerBox?.snippet) blobs.push(r.answerBox.snippet);
        for (const o of r?.organic ?? []) blobs.push(`${o.title} ${o.snippet}`);
      }),
    );
    const text = blobs.join("\n").slice(0, 4000);
    if (!text.trim()) throw new Error("no fit evidence"); // do not cache an empty/failed probe
    return text;
  }).catch(() => "");
}

// The rubric path: score each derived dimension 0..max from the evidence.
const RUBRIC_SYSTEM = `${GTM_PERSONA}

${UNTRUSTED_GUARD}

You score a CANDIDATE company against a RUBRIC of the dimensions that predict whether they genuinely NEED the founder's product, grounded ONLY in the evidence given.

For EACH dimension in the rubric return a score and a one-line why:
- Score 0 when the evidence does not show it. That is the honest default. Do NOT guess, and do NOT give credit for a dimension the evidence is silent on.
- Score the maximum only when the evidence clearly and specifically shows it.
- The "why" must name the REAL fact from the evidence (the actual technology, the actual sector, the actual role they are hiring). If you scored 0, say in a few words what is missing.
- Never invent a fact, a stack, a customer, or a number. If the evidence is silent, the score is 0.

Also return:
- companyType: 1 to 4 words for what the candidate is or does ("API testing tool", "consumer fintech app").
- dataIntensity: high | medium | low | unknown. HIGH = moves a lot of data, heavy analytics, consumer or real-time scale. LOW = a small tool or service with no data-scale problem. unknown = the evidence does not say.

Return ONLY JSON, scoring EVERY dimension id in the rubric:
{"companyType":"...","dataIntensity":"high|medium|low|unknown","dimensions":{"<dimension id>":{"score":0,"why":"..."}}}`;

// The legacy path (no rubric derived yet): one banded judgement, as before.
const BAND_SYSTEM = `${GTM_PERSONA}

${UNTRUSTED_GUARD}

You judge whether a CANDIDATE company has a genuine NEED for the founder's product, grounded ONLY in the evidence given. You are given the founder's product FIT DEFINITION (who needs it + the tech preconditions) and evidence about the candidate (web snippets, plus any hiring roles or repo engagement we observed).

Decide:
- companyType: 1 to 4 words for what the candidate is or does.
- dataIntensity: high | medium | low | unknown.
- band: "strong" = clear evidence of BOTH the tech preconditions AND the firmographic shape (a real, current need). "weak" = plausible but unconfirmed. "none" = the evidence shows they do NOT have a need (wrong kind of company, no data-scale problem). Be willing to say none.
- reasons: 1 to 3 short, specific reasons grounded in the evidence. If the evidence does not show a data stack or data scale, do NOT claim one.

Do NOT inflate a clearly-unfitting company. Do NOT invent facts. Return ONLY JSON:
{"companyType":"...","dataIntensity":"high|medium|low|unknown","band":"strong|weak|none","reasons":["..."]}`;

/**
 * Grade a candidate company's fit. Scores the user's weighted rubric when one exists,
 * else falls back to the legacy banded judgement. Safe-degrades to UNKNOWN (never a
 * penalty) on any failure, so a real prospect is never demoted by our own uncertainty.
 */
export async function qualifyFit(opts: {
  name: string;
  ownProfile?: IcpProfile | null;
  rubric?: IcpRubric | null;
  evidenceText?: string;   // evidence we already hold (hiring role text, who engaged)
  serperKey?: string;
}): Promise<FitVerdict> {
  const name = (opts.name || "").trim();
  if (!name) return UNKNOWN;

  // Deterministic pre-filter: a junk / non-company / academic name is not a buyer, so
  // skip BOTH the Serper probe AND the LLM call and return the confirmed no-fit.
  if (looksLikeJunkCompany(name) || isAcademicOrInstitution(name)) {
    return { fitScore: 0, band: "none", fired: [], companyType: "", dataIntensity: "unknown", reasons: ["Not a real operating company to sell to."] };
  }

  const def = formatIcpProfile(opts.ownProfile);
  const rubricText = formatRubric(opts.rubric);
  const probe = await gatherFitEvidence(name, opts.serperKey);
  const evidence = [opts.evidenceText?.trim(), probe].filter(Boolean).join("\n").slice(0, 4500);
  // No evidence at all: we genuinely do not know. Never penalize blindly.
  if (!evidence) return UNKNOWN;

  const useRubric = !!rubricText;
  const ck = cacheKey(
    "fit-verdict",
    useRubric ? `r${opts.rubric?.v ?? 1}` : "v1",
    name.toLowerCase(),
    (useRubric ? rubricText : def).slice(0, 160).toLowerCase(),
  );

  try {
    return await withCache<FitVerdict>(ck, TTL.LLM, async () => {
      const user = useRubric
        ? `FOUNDER PRODUCT FIT DEFINITION:\n${def || "(not specified)"}\n\nRUBRIC (score every dimension):\n${rubricText}\n\nCANDIDATE: ${name}\nEVIDENCE about the candidate:\n${fenceUntrusted(evidence)}\n\nScore the rubric as JSON.`
        : `FOUNDER PRODUCT FIT DEFINITION (who needs it + tech preconditions):\n${def || "(not specified)"}\n\nCANDIDATE: ${name}\nEVIDENCE about the candidate:\n${fenceUntrusted(evidence)}\n\nJudge the fit as JSON.`;

      const res = await route({
        task: "reason", // inherits DATA_GUARDRAIL; routes to Gemini when keyed
        messages: [
          { role: "system", content: useRubric ? RUBRIC_SYSTEM : BAND_SYSTEM },
          { role: "user", content: user },
        ],
        responseFormat: "json",
        maxTokens: 600,
      });
      const raw = extractFirstJsonObject<Record<string, unknown>>(res.content);
      if (!raw) throw new Error("unparseable fit verdict"); // do not cache a bad parse

      const di = (["high", "medium", "low", "unknown"].includes(String(raw.dataIntensity)) ? raw.dataIntensity : "unknown") as DataIntensity;
      const companyType = clean(raw.companyType);

      if (useRubric) {
        const dims = (raw.dimensions && typeof raw.dimensions === "object" ? raw.dimensions : {}) as Record<string, { score?: number; why?: string }>;
        const { fitScore, fired } = scoreRubric(dims, opts.rubric);
        // The evidence was real and nothing fired => a genuine no-fit, not uncertainty.
        const reasons = fired.length
          ? fired.slice(0, 3).map((f) => (f.why ? `${f.label}: ${f.why}` : f.label))
          : ["No evidence of the conditions that create a need for this product."];
        return { fitScore, band: bandFromFitScore(fitScore), fired, companyType, dataIntensity: di, reasons };
      }

      const band = (["strong", "weak", "none"].includes(String(raw.band)) ? raw.band : "weak") as FitBand;
      const reasons = (Array.isArray(raw.reasons) ? raw.reasons : []).map(clean).filter(Boolean).slice(0, 3);
      return { fitScore: fitScoreFromBand(band), band, fired: [], companyType, dataIntensity: di, reasons };
    });
  } catch (e) {
    console.warn("[companion] qualifyFit failed:", e instanceof Error ? e.message : e);
    return UNKNOWN; // uncertain, and now genuinely not penalized
  }
}

const FIT_CONCURRENCY = 5;
async function mapBounded<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

/**
 * Grade fit for a batch of accounts (bounded concurrency; each verdict is cached per
 * company, so repeat scans are cheap). Capped to bound cost. Returns id -> verdict.
 */
export async function qualifyAccounts(
  accounts: { id: string; name: string; evidenceText?: string }[],
  ownProfile: IcpProfile | null | undefined,
  serperKey: string | undefined,
  cap = 50,
  rubric?: IcpRubric | null,
): Promise<Record<string, FitVerdict>> {
  const out: Record<string, FitVerdict> = {};
  const results = await mapBounded(accounts.slice(0, cap), FIT_CONCURRENCY, async (a) => ({
    id: a.id,
    v: await qualifyFit({ name: a.name, ownProfile, rubric, evidenceText: a.evidenceText, serperKey }).catch(() => null),
  }));
  for (const r of results) if (r.v) out[r.id] = r.v;
  return out;
}

/**
 * Apply fit verdicts to the accounts in memory. Fit and signal are ORTHOGONAL: this
 * attaches the fit axis (score, fired dimensions, band, reasons) and NEVER rewrites the
 * signal score. It also heals accounts stored before the split, whose `score` was the
 * blended number, by restoring the preserved raw signal. Idempotent.
 */
export function applyFitToMemory(mem: SignalMemory, verdicts: Record<string, FitVerdict>): void {
  const now = new Date().toISOString();
  for (const [id, v] of Object.entries(verdicts)) {
    const a = mem.accounts?.[id];
    if (!a || !v) continue;
    // `score` is the raw signal from here on. Legacy rows stored the blended value in
    // `score` and the raw in `signalScore`, so prefer the preserved raw to un-blend them.
    const raw = a.signalScore ?? a.score;
    a.signalScore = raw;
    a.score = raw;
    a.fitScore = v.fitScore;
    a.fitDimensions = v.fired;
    if (v.band) a.fitBand = v.band;
    else delete a.fitBand; // unknown fit shows no band rather than a misleading "weak"
    a.fitReasons = v.reasons;
    a.fitAt = now;
    if (v.companyType) a.companyType = v.companyType;
    a.dataIntensity = v.dataIntensity;
  }
}
