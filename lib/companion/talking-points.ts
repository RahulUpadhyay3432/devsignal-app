// Talking points — up to 3 quick ANGLES a founder can riff on for one account,
// lighter than the full draft. Grounded in the account's real signal (one LLM call).
// Honest empty array on failure. No em-dashes, ever. Mirrors lib/companion/draft.ts.

import "server-only";
import { route, parseJSON, GTM_PERSONA } from "@/lib/llm-router";
import { UNTRUSTED_GUARD, fenceUntrusted } from "@/lib/llm-guard";

export interface TalkingPoint { angle: string; why: string }

const SYSTEM = `${GTM_PERSONA}

${UNTRUSTED_GUARD}

You give a DevTool founder up to 3 TALKING POINTS for a conversation with a target company. These are angles to lead with or ask about, not a finished message.

The signal (a fork, a star, an open role, competitor use) tells the founder WHO is worth talking to and WHY. It is internal. The angles the founder actually opens with should lead with the recipient's problem or goal, not the tracked action. "I saw you fork our repo" reads as surveillance; "here is a cleaner way to do X" is welcome.

RULES, read before writing a word:
1. Each "angle" leads with the recipient's likely problem or goal, tied to YOUR TOOL's real capability against THEIR situation. Ground it in the CONTEXT, but do NOT make the angle "mention that they forked/starred/posted" or name a date. No generic advice that could fit any company. Never invent a fact, number, name, or quote that is not in the CONTEXT.
2. "why" is one short clause on why this angle lands for THIS company (this is where the signal explains the relevance, for the founder's eyes, not the opener).
3. Voice: plain and direct, peer to peer. Banned words: leverage, synergy, excited to connect, circle back, reach out, touch base, just wanted to.
4. PUNCTUATION, hard rule: never use an em-dash or an en-dash. Use a comma, a period, or rephrase.

Return ONLY JSON in this shape: { "points": [ { "angle": "...", "why": "..." } ] }  (0 to 3 items, fewer is fine)`;

/**
 * Up to 3 talking-point angles for a target company, grounded in the supplied
 * context (the account's real signals). One LLM call. Returns [] on any failure so
 * callers degrade gracefully (the block simply hides).
 */
export async function generateTalkingPoints(userTool: string, company: string, context: string): Promise<TalkingPoint[]> {
  if (!company || !context) return [];
  try {
    const resp = await route({
      task: "synthesize",
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: `YOUR TOOL: ${userTool || "(not specified)"}\n\nTARGET COMPANY: ${company}\n\nCONTEXT (the real signals):\n${fenceUntrusted(context)}` },
      ],
      responseFormat: "json",
      maxTokens: 500,
      config: { preferredProvider: "anthropic" },
    });
    const raw = parseJSON<{ points?: unknown }>(resp);
    const arr = Array.isArray(raw.points) ? raw.points : [];
    const clean = (s: unknown) => (typeof s === "string" ? s.trim().replace(/\s*[—–]\s*/g, ", ") : "");
    return arr
      .map((p) => ({ angle: clean((p as Record<string, unknown>)?.angle), why: clean((p as Record<string, unknown>)?.why) }))
      .filter((p) => p.angle)
      .slice(0, 3);
  } catch (e) {
    console.warn("[companion] generateTalkingPoints failed:", e instanceof Error ? e.message : e);
    return [];
  }
}
