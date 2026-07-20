// The account "analyst take" — one LLM call that interprets a single account's real
// signal in light of the founder's OWN stage, grounds the move in a REAL case study
// (returned so the UI can show it), and adapts the play to the founder's scale.
//
// Honest by construction: every claim is anchored in the supplied signal / context;
// the precedent is picked from a real corpus list (or none); external text is fenced;
// on any failure the take is "" so the deep-dive falls back to its deterministic read.
// No em-dashes, ever.

import "server-only";
import { route, parseJSON, GTM_PERSONA, ANTI_GENERIC } from "@/lib/llm-router";
import { GTM_FUNDAMENTALS } from "@/lib/knowledge/gtm-fundamentals";
import { caseContextLine } from "@/lib/knowledge/retrieve";
import { UNTRUSTED_GUARD, fenceUntrusted } from "@/lib/llm-guard";
import type { CaseStudy } from "@/lib/knowledge/case-studies";

export interface Precedent {
  company: string;
  space: string;
  mechanic: string; // the transferable play
  outcome: string;
  sourceUrl: string;
  context?: string; // stage / metric / timeline line (caseContextLine), when available
}
export interface AnalystPoint {
  label: string; // "The signal" | "Why it is a window" | "Your move"
  text: string;
}
export interface AnalystTake {
  points: AnalystPoint[];
  precedent: Precedent | null;
  summary: string;       // one grounded executive sentence (buying-journey read); "" when thin
  watchOuts: string[];   // 0-3 honest caveats drawn only from what the signal shows; [] when none
}

const SYSTEM = `${GTM_PERSONA}

${ANTI_GENERIC}

${GTM_FUNDAMENTALS}

${UNTRUSTED_GUARD}

You are the founder's GTM analyst. You are given YOUR TOOL (what the founder sells), the FOUNDER's own funding stage, a TARGET account with a real signal (who engaged the founder's repo and how), optionally the target's own stage and recent public activity, and a short list of REAL case studies.

Write a tight ANALYST TAKE on this ONE account as exactly THREE short, scannable points, in this order:
1. label "The signal" — what they actually did and what it means (e.g. a fork is dependency-level intent, not a bookmark).
2. label "Why it is a window" — why now is a buying window for YOUR TOOL. Base this on the REAL engagement signal you were given (the fork / star / hiring, which is current) and on VERIFIED recent public activity if any was provided. Do not manufacture timing.
3. label "Your move" — the single sharpest, lowest-friction approach, adapted to the FOUNDER's stage.
Each point is ONE or at most two sentences, specific to THIS target, no fluff. Then name the ONE case study from the list whose play best fits, by its exact company name (or "" if none genuinely fits).

ALSO produce two grounded fields:
- "summary": ONE short executive sentence placing this account in its buying journey, based ONLY on the REAL signals given (e.g. "Early interest from a single engager, not yet a buying window" vs "A stacked, current window: a fork plus a fresh public trigger"). If the signal is thin, say so plainly. Empty string if you have nothing real to say.
- "watchOuts": 0 to 3 honest caveats a founder should know BEFORE spending time, drawn ONLY from what the signal does or does not show (e.g. "Only one engager so far", "A star, not a fork, so interest not dependency", "The public activity is undated or old", "No confirmed decision-maker identified", "Grades a weak fit"). Never invent a risk, never a churn/health claim (you have no post-sale data). Empty array if there is nothing honest to flag.

RULES, read before writing a word:
1. Ground every claim in the real signal or the provided context. Never invent a fact, number, person, role, or company not given. If you were not given a dollar amount, a role title, or a date, do not state one.
2. RECENCY, hard rule. Never use "just", "recently", "now", "fresh", or "this week" about any public activity unless it was given to you WITH a verifiable recent date. Public activity tagged "DATE UNKNOWN" or dated more than two years ago is BACKGROUND only, never the timing reason: a funding round from years ago is NOT a buying window. When there is no verified recent activity, the window IS the engagement signal you were given (the fork / star / hiring), because that is current. Never speculate that they are "months away from needing" something.
3. Stage rule: tailor the move to the FOUNDER's stage. A seed team cannot run an enterprise land-and-expand, so adapt any larger-company play to their scale and never recommend a motion they cannot run yet.
4. Lead with the pain or opportunity the signal implies, not pleasantries. Be specific to THIS target's situation, never advice that could fit any company.
5. Pick the precedent by buyer-pain match, not surface keywords. If none genuinely fits, set precedentCompany to "".
6. PUNCTUATION, hard rule: never use an em-dash or an en-dash. No "—", no "–". Use a comma, a period, or rephrase.

7. "summary" and "watchOuts" are grounded reads of the SUPPLIED signal ONLY, never invented. A thin account gets an honest thin summary and honest watch-outs, not a fabricated fuller picture.

Return ONLY JSON in this shape: { "points": [ { "label": "The signal", "text": "..." }, { "label": "Why it is a window", "text": "..." }, { "label": "Your move", "text": "..." } ], "precedentCompany": "exact company name from the list, or empty string", "summary": "one grounded executive sentence, or empty", "watchOuts": ["honest caveat", "..."] }`;

/**
 * Generate the analyst take for one account. Returns { take: "", precedent: null }
 * on any failure so the caller degrades to the deterministic read.
 */
export async function generateAnalystTake(opts: {
  userTool: string;
  userStage: string; // formatFunding(mem.funding) — may be ""
  company: string;
  signal: string; // buildAccountSignal(account)
  theirStage: string; // "Series B, funded 2025" — may be ""
  recentActivity: string; // detectSignal.signal — already recency-honest — may be ""
  activityDate: string; // detectSignal.date — verifiable date or "" (unknown)
  cases: CaseStudy[];
}): Promise<AnalystTake> {
  const { userTool, userStage, company, signal, theirStage, recentActivity, activityDate, cases } = opts;
  if (!company || !signal) return { points: [], precedent: null, summary: "", watchOuts: [] };

  try {
    const caseList = cases
      .map((c, i) => {
        const ctx = caseContextLine(c);
        return `${i + 1}. ${c.company} (${c.space}) — ${c.challenge}, ${c.motion} motion. Play: ${c.play} Result: ${c.outcome}${ctx ? ` [${ctx}]` : ""}`;
      })
      .join("\n");
    // The recent activity is fed with its real date (or "DATE UNKNOWN"), never the
    // misleading "RECENT" label, so the model can only call it timely when it is dated.
    const activityLine = recentActivity
      ? `TARGET PUBLIC ACTIVITY (verified, ${activityDate ? `dated ${activityDate}` : "DATE UNKNOWN, treat as background only"}):\n${fenceUntrusted(recentActivity)}`
      : "";
    const user = [
      `YOUR TOOL: ${userTool || "(not specified)"}`,
      userStage ? `FOUNDER STAGE: ${userStage}` : "",
      `TARGET COMPANY: ${company}`,
      theirStage ? `TARGET STAGE (background, not a timing signal): ${theirStage}` : "",
      `SIGNAL (real, who engaged and how, this is CURRENT):\n${fenceUntrusted(signal)}`,
      activityLine,
      `CASE STUDIES (pick at most ONE by exact company name):\n${caseList || "(none provided)"}`,
    ].filter(Boolean).join("\n\n");

    const resp = await route({
      task: "synthesize",
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: user },
      ],
      responseFormat: "json",
      maxTokens: 750,
      config: { preferredProvider: "anthropic" },
    });

    const raw = parseJSON<{ points?: unknown; precedentCompany?: unknown; summary?: unknown; watchOuts?: unknown }>(resp);
    const deDash = (s: string) => s.replace(/\s*[—–]\s*/g, ", ");
    const points: AnalystPoint[] = Array.isArray(raw.points)
      ? raw.points
          .map((p) => {
            const o = p && typeof p === "object" ? (p as Record<string, unknown>) : {};
            const label = typeof o.label === "string" ? deDash(o.label.trim()) : "";
            const text = typeof o.text === "string" ? deDash(o.text.trim()) : "";
            return { label, text };
          })
          .filter((p) => p.text)
          .slice(0, 4)
      : [];
    // Prefer the LLM's buyer-pain pick; when it declines (or names one not in the
    // list), fall back to the top SEMANTICALLY-retrieved case so the deep-dive always
    // has a genuinely per-account precedent (the cases were retrieved on this account's
    // situation). Framed softly as "a play that worked in a similar situation", so a
    // best-available match is honest even when it is not a perfect buyer-pain fit.
    const picked = typeof raw.precedentCompany === "string" ? raw.precedentCompany.trim().toLowerCase() : "";
    const match = (picked ? cases.find((c) => c.company.toLowerCase() === picked) : undefined) ?? cases[0];
    const precedent: Precedent | null = match
      ? { company: match.company, space: match.space, mechanic: match.play, outcome: match.outcome, sourceUrl: match.sourceUrl, context: caseContextLine(match) }
      : null;
    const summary = typeof raw.summary === "string" ? deDash(raw.summary.trim()) : "";
    const watchOuts = (Array.isArray(raw.watchOuts) ? raw.watchOuts : [])
      .map((w) => (typeof w === "string" ? deDash(w.trim()) : ""))
      .filter(Boolean)
      .slice(0, 3);
    return { points, precedent, summary, watchOuts };
  } catch (e) {
    console.warn("[companion] generateAnalystTake failed:", e instanceof Error ? e.message : e);
    return { points: [], precedent: null, summary: "", watchOuts: [] };
  }
}
