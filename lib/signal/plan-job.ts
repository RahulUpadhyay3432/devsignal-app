// The job PLANNER. Maps a natural-language request to ONE grounded job template + its
// params. This is the ONLY LLM step in the agent, and it can only CLASSIFY + EXTRACT,
// never produce a result: a deterministic pre-classifier handles the clear cases, then a
// cheap classify call picks a template for the rest. The user confirms the plan before it
// runs (plan-before-run), and every extracted entity is VERIFIED downstream by the
// grounded pipeline, so a hallucinated name is killed with a cited reason. No em-dashes.

import "server-only";
import { route, parseJSON } from "@/lib/llm-router";
import { fenceUntrusted } from "@/lib/llm-guard";
import { parseImportList } from "@/lib/companion/import";
import { TEMPLATE_META, getTemplate } from "@/lib/signal/orchestrate";
import type { SignalMemory } from "@/lib/signal/types";

export interface JobPlan {
  templateId: string | null;                 // null = unsure; the UI offers explicit chips
  params: Record<string, unknown>;
  confidence: "high" | "low";
  rationale: string;
}

// Deterministic pre-classifier: the clear-cut cases, no LLM. Returns null when unsure.
function preClassify(message: string): { templateId: string; params: Record<string, unknown> } | null {
  const m = message.trim();

  // A pasted / listed set of companies -> vet-and-rank. Strip a leading intent phrase
  // ("vet these:", "verify:", "rank ..."), then see if the rest parses to 2+ names.
  const listBody = m.replace(/^\s*(vet(\s+and\s+rank)?|verify|check|rank|score|qualify|clean|validate)\b[^\n:]*:?\s*/i, "");
  if (/\n/.test(m) || m.split(",").length >= 3) {
    const names = parseImportList(listBody);
    if (names.length >= 2) return { templateId: "vet-and-rank", params: { names } };
  }

  // Position / pitch against a named competitor.
  const pos = m.match(/\b(?:position|pitch|compete|differentiate)\b[^\n]*?\b(?:against|vs\.?|versus)\s+(.+)$/i);
  if (pos) {
    const competitor = pos[1].replace(/["'?.!]+$/g, "").replace(/\s+(?:for\s+(?:me|us)|please)\s*$/i, "").trim();
    if (competitor && competitor.split(/\s+/).length <= 6) return { templateId: "position-vs-competitor", params: { competitor } };
  }

  // Find / discover NEW buyers.
  if (/\b(?:find|discover|source|surface|get me)\b[^.\n]*\b(?:buyers|prospects|leads|accounts|companies|customers|fits)\b/i.test(m)) {
    return { templateId: "find-verify-buyers", params: {} };
  }

  // Re-verify / refresh the tracked list.
  if (/\b(?:re[-\s]?verify|re[-\s]?check|re[-\s]?grade|refresh|re[-\s]?run)\b[^.\n]*\b(?:list|accounts|pipeline|companies|buyers)\b/i.test(m)) {
    return { templateId: "reverify-list", params: {} };
  }

  // Deep-research ONE named company.
  const research = m.match(/^\s*(?:deep[-\s]?research|research|dig into|deep[-\s]?dive(?:\s+into)?|look into|tell me about|analys[ez])\s+(.+)$/i);
  if (research) {
    const name = research[1]
      .replace(/["'?.!]+$/g, "")
      .replace(/\s+(?:for\s+(?:me|us|my\s+\w+)|please|thanks|thank you)\s*$/i, "")
      .trim();
    if (name && name.split(/\s+/).length <= 6) return { templateId: "deep-research-account", params: { name } };
  }

  return null;
}

const PLAN_SYSTEM = (menu: string) => `You route a GTM request to ONE job, or to none. You do NOT answer the request or invent any result; you only pick the job and pull out its parameters from the user's words.

JOBS:
${menu}

Rules:
- Pick the SINGLE best-fitting job id, or null if none clearly fits (a general question is null).
- Pull params only from the user's message. Never invent a company name; if the user did not name one, leave it out.
- If the message is a list of companies, use "vet-and-rank" with the list as {"list": "<the companies, one per line or comma-separated>"}.
- Be honest about confidence: "low" if you are guessing.
Return ONLY JSON: {"templateId": "<id or null>", "params": { ... }, "confidence": "high" | "low"}.`;

/**
 * Plan a job from a natural-language message. Deterministic first, then one cheap classify
 * call; returns { templateId: null } when unsure so the caller offers explicit job chips.
 * The plan is a proposal only; it is never executed without the user's confirmation.
 */
export async function planJob(message: string, _mem: SignalMemory): Promise<JobPlan> {
  const msg = (message || "").trim();
  if (!msg) return { templateId: null, params: {}, confidence: "low", rationale: "Empty message." };

  const pre = preClassify(msg);
  if (pre) return { templateId: pre.templateId, params: pre.params, confidence: "high", rationale: "Matched a clear pattern." };

  try {
    const menu = TEMPLATE_META.map((t) => `- ${t.id}: pick when ${t.when}. params: ${t.params.join(", ")}.`).join("\n");
    const res = await route({
      task: "classify",
      messages: [
        { role: "system", content: PLAN_SYSTEM(menu) },
        { role: "user", content: `USER MESSAGE:\n${fenceUntrusted(msg)}\n\nReturn the JSON.` },
      ],
      responseFormat: "json",
      maxTokens: 220,
    });
    const p = parseJSON<{ templateId?: string | null; params?: Record<string, unknown>; confidence?: string }>(res);
    const id = typeof p.templateId === "string" ? p.templateId.trim() : null;
    if (!id || !getTemplate(id)) return { templateId: null, params: {}, confidence: "low", rationale: "No job clearly fit; pick one below." };
    return {
      templateId: id,
      params: (p.params && typeof p.params === "object") ? p.params : {},
      confidence: p.confidence === "high" ? "high" : "low",
      rationale: "Classified from your message.",
    };
  } catch {
    // Classifier unavailable: do not guess, let the user pick.
    return { templateId: null, params: {}, confidence: "low", rationale: "Could not classify; pick a job below." };
  }
}
