// Companion over the scan's accounts — the light pass.
// Turns the scan's warm accounts into a ranked funnel: one quick batched LLM call
// produces a one-line read + a single headline move per account. The deep card (the
// full strategy) is the existing generateCard, run only when a row is clicked.
// Honesty is absolute: rows are labelled by their ACTUAL engagement, never more.

import { route, GTM_PERSONA, ANTI_GENERIC } from "@/lib/llm-router";
import { UNTRUSTED_GUARD, fenceUntrusted } from "@/lib/llm-guard";
import { extractFirstJsonObject } from "./signal";
import { adaptiveBoost, FIT_STRONG } from "@/lib/signal/scoring";
import { HIDDEN_STATUSES } from "@/lib/signal/types";
import { buildSignalStack } from "@/lib/signal/compound";
import { isAcademicOrInstitution, looksLikeJunkCompany } from "@/lib/signal/util";
import type { SignalMemory, StoredAccount } from "@/lib/signal/types";

export interface AccountRead {
  id: string;
  name: string;
  score: number;
  /** Deterministic honesty label, never LLM-written: "starred you", "hiring in your space", etc. */
  engagement: string;
  /** Trace node 1: the real signal found, e.g. "@jdoe (Jane Doe), matched kafka, cdc". */
  signalDetail: string;
  /** Trace node 2: how the company was resolved, e.g. "repo stars". */
  via: string;
  /** One line: who they are and why they matter. */
  read: string;
  /** One line: the single best first move. */
  headlineMove: string;
}

// ─── User's own tool (the one-liner the companion pitches) ────────────────────

export function resolveUserTool(mem: SignalMemory): string {
  const icp = mem.icp?.description?.trim();
  if (icp) return icp;
  const cat = mem.baseline?.readResult?.repo?.category?.trim();
  const name = mem.baseline?.readResult?.repo?.displayName?.trim();
  if (cat && name) return `${name}, ${cat}`;
  if (cat) return cat;
  if (name) return name;
  return mem.icp?.repo?.trim() ?? "";
}

// ─── Account selection (warm first, honest fallback so the list is never empty) ──

const isOpen = (a: StoredAccount) => !HIDDEN_STATUSES.includes(a.status);

/**
 * Top accounts for the funnel. Prefer strict-warm (engagement tier, score >= 92).
 * If there are fewer than 5 of those, fall back to the top accounts by score
 * regardless of tier so the list is never empty. Warm accounts still sort first
 * (they score highest), and every row is labelled by its real engagement.
 */
export function pickFunnelAccounts(mem: SignalMemory, limit = 10): StoredAccount[] {
  // Drop academic/institution accounts (a student's star from "Gatech" is not a
  // prospect) at read time, so already-stored ones disappear without a migration.
  const open = Object.values(mem.accounts ?? {}).filter(isOpen).filter((a) => !a.invalid && !isAcademicOrInstitution(a.name) && !looksLikeJunkCompany(a.name));
  // Gate on the raw SIGNAL (BASE.engagement is exactly 92), not the old blended score,
  // so the fit axis no longer drops a warm engager under its own strict-warm gate.
  const sig = (a: StoredAccount) => a.signalScore ?? a.score;
  const warm = open
    .filter((a) => a.tier === "warm" && sig(a) >= 92)
    .sort((a, b) => sig(b) - sig(a));

  if (warm.length >= 5) return warm.slice(0, limit);
  return open.sort((a, b) => sig(b) - sig(a)).slice(0, limit);
}

/**
 * Outbound accounts — everything worth reaching out to that is NOT warm (has not
 * engaged YOUR repo). This is the OUTBOUND pillar: companies adopting a competitor's
 * OSS (the exact pain), companies hiring in your space, and validated ICP-fit
 * lookalikes. A SEPARATE list from the inbound funnel, ranked by score. Surfaced on
 * the home "Outbound" section + the accounts routes.
 */
export function pickOutbound(mem: SignalMemory): StoredAccount[] {
  // Outbound value ladder (the founder's lens): a sector-lookalike of a won customer
  // that ALSO shows a signal is best; then a pure sector-lookalike (proven sector,
  // no signal); then a competitor-OSS adopter (the exact pain); then a product-ICP
  // fit; then hiring. Cap EACH rank so all surface (a big list cannot bury the rest).
  const isWarm = (a: StoredAccount) => (a.evidence ?? []).some((e) => e.kind === "engagement" && !e.source.endsWith(":competitor"));
  const hasSignal = (a: StoredAccount) => (a.evidence ?? []).some((e) => e.kind === "hiring" || e.source.endsWith(":competitor"));
  const strongFit = (a: StoredAccount) => (a.fitScore ?? -1) >= FIT_STRONG;
  const rank = (a: StoredAccount): number => {
    const ev = a.evidence ?? [];
    if (a.lookalikeOf && hasSignal(a)) return 5; // sector lookalike + a signal
    if (a.lookalikeOf) return 4;                 // sector lookalike of a won customer
    if (ev.some((e) => e.source.endsWith(":competitor"))) return 3; // on a competitor's OSS
    // Product-ICP fit: came from outbound-fit discovery OR graded strong on the rubric.
    // Keying on the fit AXIS (not just discovery provenance) fixes the gap where a
    // strong-fit account with no lookalike / fit-kind evidence used to vanish entirely.
    if (ev.some((e) => e.kind === "fit") || strongFit(a)) return 2;
    if (ev.some((e) => e.kind === "hiring")) return 1; // hiring in your space
    return 0;
  };
  const caps: Record<number, number> = { 5: 8, 4: 8, 3: 6, 2: 6, 1: 4 };
  const buckets = new Map<number, StoredAccount[]>();
  for (const a of Object.values(mem.accounts ?? {})) {
    // A confirmed no-fit company has no reason to be a proactive (outbound) target.
    if (!isOpen(a) || a.invalid || isAcademicOrInstitution(a.name) || looksLikeJunkCompany(a.name) || a.fitBand === "none" || isWarm(a)) continue;
    const r = rank(a);
    if (r === 0) continue;
    (buckets.get(r) ?? buckets.set(r, []).get(r)!).push(a);
  }
  const out: StoredAccount[] = [];
  // Outbound is a FIT-first list, so rank by fitScore within a bucket, then signal.
  const outSort = (x: StoredAccount, y: StoredAccount) =>
    (y.fitScore ?? -1) - (x.fitScore ?? -1) || (y.signalScore ?? y.score) - (x.signalScore ?? x.score);
  for (const r of [5, 4, 3, 2, 1]) {
    out.push(...(buckets.get(r) ?? []).sort(outSort).slice(0, caps[r]));
  }
  return out;
}

// ─── Run pipeline summary + learning (the honest "how it worked" data) ──────────

const SOURCE_LABELS: Record<string, string> = {
  "github-stars": "repo stars",
  "github-forks": "repo forks",
  "github-contributors": "repo contributors",
  "github-usage": "runs your tool",
  "hn-hiring": "HN hiring",
};

export interface Pipeline {
  sources: string[]; // friendly source names actually present, e.g. ["repo stars", "HN hiring"]
  resolved: number;  // companies resolved across the run
  shown: number;     // how many made the funnel
}

/** Real counts for the run flowchart. Everything from memory, nothing invented. */
export function buildPipeline(mem: SignalMemory, shown: number): Pipeline {
  const all = Object.values(mem.accounts ?? {});
  const sources = new Set<string>();
  for (const a of all) {
    for (const e of a.evidence ?? []) {
      sources.add(SOURCE_LABELS[e.source] ?? e.source);
    }
    if (!a.evidence?.length && a.source) sources.add(SOURCE_LABELS[a.source] ?? a.source);
  }
  return { sources: [...sources], resolved: all.length, shown };
}

/** The real learning note from win-based adaptive scoring, or null when there are no wins yet. */
export function learningNote(mem: SignalMemory): string | null {
  return adaptiveBoost(mem).note;
}

/** Honest engagement label from the real evidence. Never implies more heat than exists. */
export function engagementLabel(a: StoredAccount): string {
  const kinds = new Set((a.evidence ?? []).map((e) => e.kind));
  if (kinds.has("engagement")) {
    const labels = new Set(
      (a.evidence ?? []).filter((e) => e.kind === "engagement").map((e) => e.label.toLowerCase()),
    );
    if (labels.has("starred") && labels.has("forked")) return "starred + forked you";
    if (labels.has("forked")) return "forked you";
    if (labels.has("starred")) return "starred you";
    return "engaging your repo";
  }
  if (kinds.has("hiring")) return "hiring in your space";
  return "low signal";
}

/** Short "what we saw" line for the trace: who engaged + the keywords that matched. */
export function signalDetail(a: StoredAccount): string {
  const who = (a.evidence ?? [])
    .map((e) => e.detail)
    .filter(Boolean)
    .slice(0, 2)
    .join(", ");
  const kw = a.matchedKeywords?.length ? `matched ${a.matchedKeywords.slice(0, 4).join(", ")}` : "";
  return [who, kw].filter(Boolean).join(", ") || a.summary || engagementLabel(a);
}

/** Friendly source(s) that resolved this company, for the trace. */
export function resolvedVia(a: StoredAccount): string {
  const set = new Set<string>();
  for (const e of a.evidence ?? []) set.add(SOURCE_LABELS[e.source] ?? e.source);
  if (!set.size && a.source) set.add(SOURCE_LABELS[a.source] ?? a.source);
  return [...set].join(" + ") || "the scan";
}

/** Deterministic signal text from the scan evidence — fed to the LLM and to the deep card. */
export function buildAccountSignal(a: StoredAccount): string {
  const parts: string[] = [];
  if (a.summary?.trim()) parts.push(a.summary.trim());
  // Lead with the COMPOUND stack (engagement + funding/launch trigger + competitor-OSS
  // + hiring), ordered strongest-first, so the LLM reasons from the full picture and
  // does not miss a funding/launch trigger that sits past the raw-evidence cap.
  const stack = buildSignalStack(a);
  if (stack.facets.length) parts.push(`Signal stack: ${stack.facets.map((f) => f.detail).join("; ")}`);
  const ev = (a.evidence ?? [])
    .filter((e) => e.kind === "engagement")
    .slice(0, 4)
    .map((e) => `${e.label}${e.detail ? ` (${e.detail})` : ""}`)
    .filter(Boolean);
  if (ev.length) parts.push(`Who engaged: ${ev.join("; ")}`);
  if (a.role?.trim()) parts.push(`Context: ${a.role.trim()}`);
  if (a.matchedKeywords?.length) parts.push(`Matched on ${a.matchedKeywords.slice(0, 6).join(", ")}`);
  return parts.join(". ");
}

// ─── Per-account honest fallback (used when the batched LLM row is missing/bad) ──

function fallbackRead(a: StoredAccount): string {
  if (a.summary?.trim()) return a.summary.trim();
  return `${a.name}, ${engagementLabel(a)}.`;
}

function fallbackMove(a: StoredAccount): string {
  const label = engagementLabel(a);
  if (label.includes("starred") || label.includes("forked") || label.includes("engaging")) {
    const who = (a.evidence ?? []).find((e) => e.kind === "engagement")?.detail;
    return who
      ? `Reach ${who} at ${a.name}, the one who engaged your repo, and ask what they are building with it.`
      : `Reach the engineer at ${a.name} who engaged your repo, and ask what they are building with it.`;
  }
  if (label.includes("hiring")) {
    return `${a.name} is hiring in your space. Reach the hiring manager with how your tool helps the role they are filling.`;
  }
  return `Reach ${a.name} with a specific, useful observation about their stack, not a pitch.`;
}

// ─── The light pass: one batched LLM call, per-account fallback ──────────────────

interface RawRead {
  index?: number;
  read?: string;
  headlineMove?: string;
}

const NO_DASH = `Never use an em-dash or an en-dash in any text. No "—", no "–". Use a comma, a period, or rephrase.`;

export async function generateAccountReads(accounts: StoredAccount[], userTool: string): Promise<AccountRead[]> {
  if (!accounts.length) return [];

  // Deterministic scaffold first — id/name/score/engagement never depend on the LLM.
  const base = accounts.map((a) => ({
    account: a,
    out: {
      id: a.id,
      name: a.name,
      score: a.score,
      engagement: engagementLabel(a),
      signalDetail: signalDetail(a),
      via: resolvedVia(a),
      read: "",
      headlineMove: "",
    } as AccountRead,
  }));

  let byIndex = new Map<number, RawRead>();
  try {
    const sys = `${GTM_PERSONA}

${ANTI_GENERIC}

${NO_DASH}

${UNTRUSTED_GUARD}

You are given the founder's TOOL and a list of warm ACCOUNTS (companies that engaged the founder's repo), each with a real signal. For EACH account, write two short lines:
- "read": one line, who they are and why they matter to the founder's tool, grounded in the signal. Do not restate the signal verbatim.
- "headlineMove": one line, the single best first move to approach them given the signal. Concrete and specific to this company, never generic ("reach out", "offer a demo", "share a case study" are banned). This is one headline move, not a full plan.

Output the JSON object and nothing else, no code fences, no commentary:
{"reads":[{"index":0,"read":"...","headlineMove":"..."}]}
Include one entry per account, keyed by its index.`;

    const user = `FOUNDER'S TOOL: ${userTool || "(not specified)"}

ACCOUNTS (each line is "[index] company :: signal"):
${fenceUntrusted(base.map((b, i) => `[${i}] ${b.account.name} :: ${buildAccountSignal(b.account)}`).join("\n"))}`;

    const resp = await route({
      task: "synthesize",
      messages: [
        { role: "system", content: sys },
        { role: "user", content: user },
      ],
      responseFormat: "json",
      maxTokens: Math.min(2000, 260 * base.length + 200),
      config: { preferredProvider: "anthropic" },
    });

    const parsed = extractFirstJsonObject<{ reads?: RawRead[] }>(resp.content);
    if (parsed?.reads?.length) {
      byIndex = new Map(parsed.reads.filter((r) => Number.isInteger(r.index)).map((r) => [Number(r.index), r]));
    }
  } catch {
    // whole-call failure -> every row uses its honest fallback below
  }

  // Per-account merge: use the LLM row when valid, else fall back for that row only.
  return base.map((b, i) => {
    const r = byIndex.get(i);
    const read = r?.read?.trim();
    const move = r?.headlineMove?.trim();
    return {
      ...b.out,
      read: read || fallbackRead(b.account),
      headlineMove: move || fallbackMove(b.account),
    };
  });
}
