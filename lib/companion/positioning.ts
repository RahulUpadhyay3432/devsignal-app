// Competitor positioning — up to 3 angles for how to position YOUR tool against a
// named competitor, grounded in the user's own tool + stage/playbook. One LLM call.
// HONEST: angles for your OWN pitch, never fabricated claims about the competitor's
// product. Empty array on failure. No em-dashes. Mirrors lib/companion/draft.ts.

import "server-only";
import { route, parseJSON, GTM_PERSONA } from "@/lib/llm-router";
import { UNTRUSTED_GUARD, fenceUntrusted } from "@/lib/llm-guard";

export interface PositioningAngle { angle: string; why: string }

const SYSTEM = `${GTM_PERSONA}

${UNTRUSTED_GUARD}

You give a DevTool founder up to 3 POSITIONING ANGLES for talking about THEIR tool versus a named competitor.

RULES, read before writing a word:
1. Every angle is about how to frame YOUR TOOL's own strength, NOT a claim about the competitor's product. Never state a fact, metric, or weakness about the competitor that is not in the CONTEXT, and never bad-mouth them.
2. Ground each angle in YOUR TOOL's real capability + the user's stage/playbook from the CONTEXT. No generic "we are faster / cheaper / better" lines.
3. "why" is one short clause on the buyer or moment this angle wins with.
4. Voice: plain and direct. Banned words: leverage, synergy, best-in-class, game-changer, killer, blazing.
5. PUNCTUATION, hard rule: never use an em-dash or an en-dash. Use a comma, a period, or rephrase.

Return ONLY JSON in this shape: { "angles": [ { "angle": "...", "why": "..." } ] }  (0 to 3 items, fewer is fine)`;

/**
 * Up to 3 positioning angles for YOUR tool vs a competitor, grounded in the supplied
 * context (your stage + playbook). One LLM call. Returns [] on any failure so the
 * block hides. Never fabricates claims about the competitor.
 */
export async function generatePositioning(userTool: string, competitor: string, context: string): Promise<PositioningAngle[]> {
  if (!userTool || !competitor) return [];
  try {
    const resp = await route({
      task: "synthesize",
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: `YOUR TOOL: ${userTool}\n\nCOMPETITOR: ${competitor}\n\nCONTEXT (your stage + playbook, may be empty):\n${fenceUntrusted(context || "(none provided)")}` },
      ],
      responseFormat: "json",
      maxTokens: 500,
      config: { preferredProvider: "anthropic" },
    });
    const raw = parseJSON<{ angles?: unknown }>(resp);
    const arr = Array.isArray(raw.angles) ? raw.angles : [];
    const clean = (s: unknown) => (typeof s === "string" ? s.trim().replace(/\s*[—–]\s*/g, ", ") : "");
    return arr
      .map((p) => ({ angle: clean((p as Record<string, unknown>)?.angle), why: clean((p as Record<string, unknown>)?.why) }))
      .filter((p) => p.angle)
      .slice(0, 3);
  } catch (e) {
    console.warn("[companion] generatePositioning failed:", e instanceof Error ? e.message : e);
    return [];
  }
}
