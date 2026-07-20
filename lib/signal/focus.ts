// Focus tab — "What's the one move this week?"
//
// Generates recommendations over EXISTING data only: the user's scored accounts
// (with evidence + tier + status) and memory. Selection is deterministic and
// grounded — we pick real accounts and template a grounded rationale, then ask
// the LLM ONLY to sharpen the phrasing + rank by impact/effort. If the LLM is
// unavailable the templated baseline still ships. Nothing is ever invented:
// every recommendation maps back to a real StoredAccount and its evidence.

import { route, parseJSON, GTM_PERSONA, ANTI_GENERIC } from "@/lib/llm-router";
import type { SignalMemory, StoredAccount, FocusRecommendation, FocusResult, FocusKind, ImpactEffort } from "./types";

const MAX_CANDIDATES = 5; // selected + shown (top move + ~4)
const MAX_RECS = 5;

// ─── Grounded candidate selection ─────────────────────────────────────────────

function isTriangulated(a: StoredAccount): boolean {
  const ev = a.evidence ?? [];
  return ev.some((e) => e.kind === "engagement") && ev.some((e) => e.kind === "hiring");
}

// Higher = more worth acting on now. Warm + triangulated + untouched + high score.
function priority(a: StoredAccount): number {
  let p = a.score;
  if (a.tier === "warm") p += 20;             // engaging with you = act now
  if (isTriangulated(a)) p += 15;             // corroborated intent
  if (a.status === "new") p += 12;            // not yet actioned = highest leverage
  p += Math.min((a.evidence ?? []).length, 5); // volume
  return p;
}

// Plain-language description of why this account matters, from its real evidence.
function describe(a: StoredAccount): string {
  const ev = a.evidence ?? [];
  const eng = ev.filter((e) => e.kind === "engagement");
  const hiring = ev.some((e) => e.kind === "hiring");
  const kw = a.matchedKeywords.slice(0, 2).join(", ");
  const parts: string[] = [];
  if (eng.length) {
    const verb = eng.some((e) => e.source === "github-forks") ? "forked" : "starred";
    parts.push(`${eng.length} engineer${eng.length > 1 ? "s" : ""} ${verb} your repo`);
  }
  if (hiring) parts.push(kw ? `hiring for ${kw}` : "hiring in your space");
  if (!parts.length && kw) parts.push(`matches your ICP (${kw})`);
  if (!parts.length) parts.push("matched your ICP");
  return parts.join(" and ");
}

function baselineRec(a: StoredAccount): FocusRecommendation {
  const kind: FocusKind = a.status === "new" ? "reach-out" : "follow-up";
  const desc = describe(a);
  const action = kind === "reach-out" ? `Reach out to ${a.name}` : `Follow up with ${a.name}`;
  const rationale = kind === "reach-out"
    ? `${cap(desc)} — not yet contacted. Worth a touch this week.`
    : `You're working ${a.name} (${a.status}); ${desc}. Nudge it forward.`;
  const impact: ImpactEffort = a.tier === "warm" || isTriangulated(a) ? "high" : "medium";
  return {
    accountId: a.id,
    accountName: a.name,
    kind,
    action,
    rationale,
    task: `${action} — ${desc}`,
    impact,
    effort: "low", // a single outreach / follow-up is low effort
    score: a.score,
    tier: a.tier,
    evidence: (a.evidence ?? []).slice(0, 4),
  };
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const IMPACT_N: Record<ImpactEffort, number> = { high: 3, medium: 2, low: 1 };
const EFFORT_N: Record<ImpactEffort, number> = { low: 1, medium: 2, high: 3 };
const leverage = (r: FocusRecommendation) => IMPACT_N[r.impact] / EFFORT_N[r.effort];

// ─── LLM phrasing pass (optional, never selects/invents) ──────────────────────

const FOCUS_SYSTEM_BASE = `${GTM_PERSONA}

You help the founder pick THE highest-leverage outreach move this week from a fixed list of real prospect accounts.
${ANTI_GENERIC}

STRICT GROUNDING:
- Only reference accounts from the CANDIDATES list, by their exact id.
- The prospect is the COMPANY (the account name), NEVER an individual engineer. Center the company; you may mention an engineer only as supporting detail.
- Never invent companies, people, evidence, numbers, or facts. Use ONLY the evidence shown for each account.
- Base every rationale on that account's evidence. If you can't ground it, drop it.

You write the RATIONALE only (the action is fixed). Return ONLY this JSON (no markdown):
{
  "topMoveId": "<id of the single highest impact-over-effort move>",
  "recommendations": [
    { "id": "<account id>", "rationale": "one sentence on why this COMPANY is worth contacting this week, grounded in its evidence, <=24 words", "impact": "low|medium|high", "effort": "low|medium|high" }
  ]
}`;

function buildFocusSystem(enrichment?: { gtmProcess: string; positioning: string }): string {
  if (!enrichment || (!enrichment.gtmProcess && !enrichment.positioning)) return FOCUS_SYSTEM_BASE;
  const voiceBlock = [
    enrichment.positioning ? `FOUNDER'S POSITIONING VOICE: "${enrichment.positioning}"` : "",
    enrichment.gtmProcess ? `CURRENT GTM MOTION: "${enrichment.gtmProcess}"` : "",
  ].filter(Boolean).join("\n");
  return `${FOCUS_SYSTEM_BASE}\n\nFOUNDER CONTEXT (use their voice and motion when writing rationales — do not quote verbatim, just write in their register):\n${voiceBlock}`;
}

interface LLMRec { id?: string; rationale?: string; impact?: string; effort?: string }

async function enhanceWithLLM(candidates: StoredAccount[], base: Map<string, FocusRecommendation>, enrichment?: { gtmProcess: string; positioning: string }): Promise<string | null> {
  const facts = candidates.map((a) => {
    const ev = (a.evidence ?? []).map((e) => `${e.label}${e.detail ? ` (${e.detail})` : ""}`).join("; ");
    return `[${a.id}] company=${a.name} | tier=${a.tier} | score=${a.score} | status=${a.status} | ${a.status === "new" ? "not yet actioned" : "you are working this"} | evidence: ${ev || "—"} | keywords: ${a.matchedKeywords.join(", ") || "—"}`;
  }).join("\n");

  const res = await route({
    task: "synthesize",
    messages: [
      { role: "system", content: buildFocusSystem(enrichment) },
      { role: "user", content: `CANDIDATES (the only accounts you may reference):\n${facts}\n\nPick the single top move (highest impact divided by effort) and write a grounded rationale for ${Math.min(MAX_RECS, candidates.length)} of them, ranked best first.` },
    ],
    responseFormat: "json",
    maxTokens: 900,
  });

  const parsed = parseJSON<{ topMoveId?: string; recommendations?: LLMRec[] }>(res);
  const recs = parsed.recommendations ?? [];
  const valid = (v: unknown): v is ImpactEffort => v === "low" || v === "medium" || v === "high";

  // Merge LLM phrasing onto the grounded baseline — ONLY the rationale + impact/
  // effort, only for real ids. The action + task stay templated + company-centric
  // so the move can never drift onto an individual or an invented account.
  for (const r of recs) {
    const b = r.id ? base.get(r.id) : undefined;
    if (!b) continue; // drops any invented/unknown id
    if (typeof r.rationale === "string" && r.rationale.trim()) b.rationale = r.rationale.trim();
    if (valid(r.impact)) b.impact = r.impact;
    if (valid(r.effort)) b.effort = r.effort;
  }
  return parsed.topMoveId && base.has(parsed.topMoveId) ? parsed.topMoveId : null;
}

// ─── Entry point ──────────────────────────────────────────────────────────────

export async function generateFocus(mem: SignalMemory): Promise<FocusResult> {
  const now = new Date().toISOString();
  const open = Object.values(mem.accounts).filter((a) => a.status !== "dismissed" && a.status !== "won");

  // Thin-data: never invent. Point to the next step.
  if (open.length === 0) {
    const scanned = mem.scanCount > 0;

    // Baseline-state account (read done, no scan): the move IS the baseline
    // firstMove — the same one Home shows. One source of truth.
    if (!scanned && mem.baseline) {
      const r = mem.baseline.readResult;
      return {
        enough: false,
        recommendations: [],
        note: null,
        thinReason: null,
        nextStep: null,
        baselineMove: {
          repo: r.repo.displayName,
          repoFullName: r.repo.fullName,
          firstMove: mem.lastDelta?.firstMove ?? r.firstMove,
          companies: r.stargazers.companies.slice(0, 12).map((c) => ({ name: c.name, count: c.count })),
          resolved: r.stargazers.resolved,
          sampled: r.stargazers.sampled,
        },
        generatedAt: now,
      };
    }

    return {
      enough: false,
      recommendations: [],
      note: null,
      thinReason: scanned
        ? "No open accounts to act on — everything surfaced so far is dismissed or won."
        : "No accounts yet. Run your first scan to surface prospects.",
      nextStep: scanned ? "Run a fresh scan or widen your ICP in Signals." : "Go to Signals and run a scan.",
      generatedAt: now,
    };
  }

  let candidates = [...open]
    .sort((a, b) => priority(b) - priority(a) || b.score - a.score)
    .slice(0, MAX_CANDIDATES);

  // Guarantee a stalled account you're working gets a slot (spec §5): if none of
  // the top candidates is a follow-up but you have one, swap it into the last slot.
  if (!candidates.some((c) => c.status !== "new")) {
    const fu = open.filter((a) => a.status !== "new").sort((a, b) => priority(b) - priority(a))[0];
    if (fu) candidates = [...candidates.slice(0, MAX_CANDIDATES - 1), fu];
  }

  const base = new Map<string, FocusRecommendation>();
  for (const a of candidates) base.set(a.id, baselineRec(a));

  const enrichment = mem.enrichment
    ? { gtmProcess: mem.enrichment.gtmProcess, positioning: mem.enrichment.positioning }
    : undefined;

  let topMoveId: string | null = null;
  try {
    topMoveId = await enhanceWithLLM(candidates, base, enrichment);
  } catch (err) {
    console.warn("[focus] LLM phrasing failed, using grounded baseline:", err instanceof Error ? err.message : err);
  }

  let recs = [...base.values()].sort((a, b) => leverage(b) - leverage(a) || priority(byId(candidates, b.accountId)) - priority(byId(candidates, a.accountId)));
  if (topMoveId) {
    const i = recs.findIndex((r) => r.accountId === topMoveId);
    if (i > 0) recs = [recs[i], ...recs.slice(0, i), ...recs.slice(i + 1)];
  }
  recs = recs.slice(0, MAX_RECS);

  const hasWarm = open.some((a) => a.tier === "warm");
  const note = !hasWarm && !mem.icp?.repo
    ? "Add your GitHub repo in Signals to surface warm leads who already engaged with you."
    : null;

  return { enough: true, recommendations: recs, note, thinReason: null, nextStep: null, generatedAt: now };
}

function byId(list: StoredAccount[], id: string): StoredAccount {
  return list.find((a) => a.id === id)!;
}
