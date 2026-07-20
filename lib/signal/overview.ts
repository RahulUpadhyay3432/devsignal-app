// The dashboard "weekly read" — what the founder sees the moment they open Your read,
// without chatting. Two parts: deterministic metric counts (warm / hiring / competitor
// / new this week) and ONE short AI commentary that ties the signals together, names
// the single most important account + the one move, and grounds it in a real case study.
//
// Honest: counts are real counts; the commentary is anchored in the top accounts +
// the real delta + a real corpus case study; on any failure the commentary is null and
// the cards stand on their own. No em-dashes.

import "server-only";
import type { SignalMemory, StoredAccount } from "./types";
import { HIDDEN_STATUSES } from "./types";
import { route, parseJSON, GTM_PERSONA, ANTI_GENERIC } from "@/lib/llm-router";
import { GTM_FUNDAMENTALS } from "@/lib/knowledge/gtm-fundamentals";
import { formatFunding } from "./context-format";
import { resolveUserTool, buildAccountSignal } from "@/lib/companion/accounts";
import { retrieveCaseStudies, caseContextLine } from "@/lib/knowledge/retrieve";
import { isAcademicOrInstitution, looksLikeJunkCompany } from "./util";

export interface OverviewCards {
  warm: number; // accounts engaging your repo (fork/star)
  hiring: number; // accounts hiring in your space
  competitor: number; // accounts engaging a competitor's repo
  newThisWeek: number; // first surfaced in the last 7 days
  total: number;
}

const WEEK = 7 * 24 * 60 * 60 * 1_000;
const isOpen = (a: StoredAccount) => !HIDDEN_STATUSES.includes(a.status);
const isCompetitor = (a: StoredAccount) => (a.evidence ?? []).some((e) => e.source.endsWith(":competitor"));
const isWarm = (a: StoredAccount) =>
  a.tier === "warm" || (a.evidence ?? []).some((e) => e.kind === "engagement" && !e.source.endsWith(":competitor"));
const isHiring = (a: StoredAccount) =>
  (a.families ?? []).includes("hiring") || (a.evidence ?? []).some((e) => e.kind === "hiring");

/** Deterministic metric counts from the stored accounts. No LLM, no fabrication. */
export function buildOverviewCards(mem: SignalMemory, nowISO: string): OverviewCards {
  const all = Object.values(mem.accounts ?? {}).filter((a) => !a.invalid && !isAcademicOrInstitution(a.name) && !looksLikeJunkCompany(a.name));
  const open = all.filter(isOpen);
  const now = Date.parse(nowISO) || Date.parse(new Date(0).toISOString());
  const fresh = (a: StoredAccount) => {
    const t = Date.parse(a.firstSeenAt);
    return Number.isFinite(t) && now - t < WEEK;
  };
  return {
    warm: open.filter(isWarm).length,
    hiring: open.filter(isHiring).length,
    competitor: open.filter(isCompetitor).length,
    newThisWeek: open.filter(fresh).length,
    total: all.length,
  };
}

const SYSTEM = `${GTM_PERSONA}

${ANTI_GENERIC}

${GTM_FUNDAMENTALS}

You write the founder's WEEKLY SIGNAL READ for their dashboard. They open the product and want one honest paragraph: what their signals say right now, the single account that matters most this week, and the one move to make, adapted to THEIR funding stage. You may ground the move in ONE real case study by naming the company.

RULES, read before writing a word:
1. HARD LIMIT: 2 sentences, 45 words total. This is a calm dashboard line, not an essay. Sentence one names the single account that matters most this week and why. Sentence two is the one move.
2. Ground every claim in the data given. Never invent an account, number, person, or company not provided.
3. Stage rule: tailor the move to the founder's stage. A seed team cannot run an enterprise motion, so keep the move to something they can actually do this week.
4. Only if it fits the word budget, you may name one case-study company inline. Never force one; brevity wins over the cite.
5. PUNCTUATION, hard rule: never use an em-dash or an en-dash. No "—", no "–". Use a comma, a period, or rephrase.

Return ONLY JSON in this shape: { "commentary": "the weekly read" }`;

/**
 * Generate the dashboard commentary. Returns "" on any failure (the cards stand alone).
 */
export async function generateOverviewCommentary(mem: SignalMemory, cards: OverviewCards): Promise<string> {
  const open = Object.values(mem.accounts ?? {}).filter(isOpen).sort((a, b) => b.score - a.score);
  if (!open.length) return "";

  try {
    const userTool = resolveUserTool(mem);
    const userStage = formatFunding(mem.funding);
    const top = open.slice(0, 6);
    const topLines = top.map((a) => `- ${a.name} (why-now ${Math.round(a.score)}): ${buildAccountSignal(a)}`).join("\n");
    const challenge = mem.baseline?.readResult.diagnosis.challenge;
    const cases = await retrieveCaseStudies(`${userTool} ${top[0]?.name ?? ""} ${(top[0]?.matchedKeywords ?? []).join(" ")}`, { k: 3, challenge }).catch(() => []);
    const caseList = cases.map((c) => { const x = caseContextLine(c); return `- ${c.company} (${c.space}): ${c.play} Result: ${c.outcome}${x ? ` [${x}]` : ""}`; }).join("\n");
    const changed = mem.lastDelta?.isQuiet
      ? "Nothing new since the last scan (quiet week)."
      : (mem.lastDigest && mem.lastDigest.trim()) || "Standing pipeline, no fresh delta computed.";

    const user = [
      `YOUR TOOL: ${userTool || "(not specified)"}`,
      userStage ? `FOUNDER STAGE: ${userStage}` : "",
      `THIS WEEK'S COUNTS: ${cards.warm} engaging your repo, ${cards.hiring} hiring in your space, ${cards.competitor} engaging a competitor, ${cards.newThisWeek} new this week (of ${cards.total} tracked).`,
      `WHAT CHANGED: ${changed}`,
      `TOP ACCOUNTS:\n${topLines}`,
      `CASE STUDIES (optional, cite at most one by company name):\n${caseList || "(none)"}`,
    ].filter(Boolean).join("\n\n");

    const resp = await route({
      task: "synthesize",
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: user },
      ],
      responseFormat: "json",
      maxTokens: 160,
      config: { preferredProvider: "anthropic" },
    });
    const raw = parseJSON<{ commentary?: unknown }>(resp);
    let c = typeof raw.commentary === "string" ? raw.commentary.trim() : "";
    c = c.replace(/\s*[—–]\s*/g, ", ");
    return c;
  } catch (e) {
    console.warn("[signal] generateOverviewCommentary failed:", e instanceof Error ? e.message : e);
    return "";
  }
}
