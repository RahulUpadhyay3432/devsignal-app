// Draft the message — one LLM call that writes a short, specific outreach message
// the founder can send to a person at a target account. Grounded in the account's
// real signals. Honest empty string on failure. No em-dashes, ever.

import "server-only";
import { route, parseJSON, GTM_PERSONA } from "@/lib/llm-router";
import { UNTRUSTED_GUARD, fenceUntrusted } from "@/lib/llm-guard";
import type { OutreachChannel } from "@/lib/signal/types";

const SYSTEM = `${GTM_PERSONA}

${UNTRUSTED_GUARD}

You draft ONE short outreach message a DevTool founder can send to a specific person or team at a target company. 2 to 4 sentences. Warm, specific, first person, sounds like a real peer wrote it.

Write for BOTH sides: the founder wants a reply, and the recipient wants to feel helped, not watched. The recipient took a normal public action (a fork, a star, a post). Being told "I saw you do X on this date" reads as surveillance and kills the reply. So use the signal to know WHO is worth a note and WHY, then lead with something useful to THEM.

RULES, read before writing a word:
1. Lead with the problem or goal the recipient likely cares about, framed as something useful to them. No pleasantries, no "congrats", no "hope you are well", no "I came across you".
2. The signal in CONTEXT is INTERNAL. It tells you who to reach and why they are relevant. Never open with it. Never write "I saw you", "I noticed you", "you forked", "you starred", never name a date, never imply you have been tracking their activity. At most you may nod lightly and naturally to the shared space ("if you are working on X"), never forensically.
3. THE RECIPIENT TEST, apply it before you finish: would this make the reader feel watched or surveilled? If yes, rewrite so it leads with value, not observation.
4. Pitch YOUR TOOL's real capability against their likely need. Specific to them, never generic advice that could fit any company. Never invent a fact, name, number, or quote that is not in the CONTEXT.
5. Offer one low-friction next step: a short answer, a sample, a pointer. Not a demo ask, not "let us schedule a call". No time pressure, no "before you move on", no urgency manufactured from the signal. Give them an easy out.
6. Voice: plain, warm, peer to peer. Banned words: leverage, synergy, excited to connect, circle back, reach out, touch base, just wanted to.
7. PUNCTUATION, hard rule: never use an em-dash or an en-dash anywhere. No "—", no "–". Use a comma, a period, or rephrase.

Return ONLY JSON in this shape: { "message": "the outreach message" }`;

/**
 * Draft one outreach message for a target company, grounded in the supplied context
 * (the account's real signals, optionally the recommended move). One LLM call.
 * Returns "" on any failure so callers can degrade gracefully.
 */
export async function generateDraft(userTool: string, company: string, context: string): Promise<string> {
  if (!company || !context) return "";
  try {
    const resp = await route({
      task: "synthesize",
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: `YOUR TOOL: ${userTool || "(not specified)"}\n\nTARGET COMPANY: ${company}\n\nCONTEXT (the real signals and the move):\n${fenceUntrusted(context)}` },
      ],
      responseFormat: "json",
      maxTokens: 400,
      config: { preferredProvider: "anthropic" },
    });

    const raw = parseJSON<{ message?: unknown }>(resp);
    let msg = typeof raw.message === "string" ? raw.message.trim() : "";
    // Belt and suspenders: strip any em/en dash the model slipped in (the rule is absolute).
    msg = msg.replace(/\s*[—–]\s*/g, ", ");
    return msg;
  } catch (e) {
    console.warn("[companion] generateDraft failed:", e instanceof Error ? e.message : e);
    return "";
  }
}

// ─── The multi-touch sequence ───────────────────────────────────────────────────
// The honest answer to the AI-SDR playbook (11x et al): DevSignal DRAFTS a whole
// follow-up cadence, the human SENDS every message. Same grounding + honesty rules
// as the single draft, just spread across 3-4 touches, each a genuinely new angle.

export interface SequenceStep {
  step: number;              // 1-based order
  channel: OutreachChannel;  // we only emit "email" or "linkedin"
  waitDays: number;          // days to wait AFTER the previous step (step 1 is 0)
  subject?: string;          // email only
  body: string;
}

const SEQUENCE_SYSTEM = `${GTM_PERSONA}

${UNTRUSTED_GUARD}

You draft a SHORT multi-touch outreach SEQUENCE (3 to 4 messages) a DevTool founder can send BY HAND to a specific person or team at a target company, over about two weeks. The human sends every message themselves. You never send anything.

Write for BOTH sides: the founder wants a reply, the recipient wants to feel helped, not watched. The recipient took a normal public action (a fork, a star, a post). Being told "I saw you do X on this date" reads as surveillance and kills the reply. Use the signal only to know WHO is worth a note and WHY. Never put it in a message.

THE SEQUENCE:
- 2 to 4 steps. Step 1 is the opener. Each later step is a FOLLOW-UP that adds a genuinely NEW angle: a different value hook, a useful resource or comparison, a specific question, then a soft break-up on the last. Never "just following up", never "bumping this", never "did you see my last note". If the context is thin, write a SHORTER sequence (2 touches) that stays a little more general but is still honest and grounded in what you have. Do not invent a fact to pad it, and do not pad with empty follow-ups.
- Channels: use "email" and "linkedin" only, in a natural mix (e.g. email opener, a linkedin touch, an email follow-up, an email break-up). Email steps carry a short subject.
- waitDays is the gap AFTER the previous step; step 1 is 0. Space them realistically (e.g. 0, 3, 4, 5).

EVERY MESSAGE obeys these rules, read them before writing a word:
1. Lead with the problem or goal the recipient likely cares about, framed as useful to them. No pleasantries, no "congrats", no "hope you are well", no "I came across you".
2. The signal is INTERNAL. Never open with it, never write "I saw you", "I noticed you", "you forked", "you starred", never name a date, never imply you track their activity. At most nod lightly to the shared space ("if you are working on X").
3. THE RECIPIENT TEST: before finishing each message, would it make the reader feel watched? If yes, rewrite so it leads with value.
4. Pitch YOUR TOOL's real capability against their likely need, specific to them, never generic. Never invent a fact, name, number, or quote that is not in the CONTEXT.
5. Each message offers one low-friction next step and an easy out. No demo ask, no "let us schedule a call", no manufactured urgency.
6. Keep each message short: 2 to 4 sentences, the break-up can be 2. Plain, warm, peer to peer. Banned words: leverage, synergy, excited to connect, circle back, reach out, touch base, just wanted to, just following up, bumping this.
7. PUNCTUATION, hard rule: never an em-dash or an en-dash anywhere. Use a comma, a period, or rephrase.

OUTPUT, hard rule: ALWAYS return the JSON object below and nothing else. Never refuse, never return prose, never explain what is missing. You always have enough to write at least a 2-touch grounded sequence from the tool and the context. Do it.

Return ONLY JSON in this shape: { "sequence": [ { "step": 1, "channel": "email", "waitDays": 0, "subject": "the subject", "body": "the message" } ] }`;

/**
 * Draft a 3-4 touch outreach sequence for a target company, grounded in the supplied
 * context (the account's real signals + the move). One LLM call. Returns [] on any
 * failure so callers degrade to the single draft.
 */
export async function generateSequence(userTool: string, company: string, context: string): Promise<SequenceStep[]> {
  if (!company || !context) return [];
  try {
    const resp = await route({
      task: "synthesize",
      messages: [
        { role: "system", content: SEQUENCE_SYSTEM },
        { role: "user", content: `YOUR TOOL: ${userTool || "(not specified)"}\n\nTARGET COMPANY: ${company}\n\nCONTEXT (the real signals and the move):\n${fenceUntrusted(context)}` },
      ],
      responseFormat: "json",
      maxTokens: 900,
      config: { preferredProvider: "anthropic" },
    });

    const raw = parseJSON<{ sequence?: unknown }>(resp);
    const arr = Array.isArray(raw.sequence) ? raw.sequence : [];
    // Belt and suspenders: strip any em/en dash the model slipped in (the rule is absolute).
    const strip = (s: string) => s.replace(/\s*[—–]\s*/g, ", ").trim();
    const clean: SequenceStep[] = [];
    for (const it of arr) {
      const o = it && typeof it === "object" ? (it as Record<string, unknown>) : {};
      const body = typeof o.body === "string" ? strip(o.body) : "";
      if (!body) continue;
      const channel: OutreachChannel = o.channel === "linkedin" ? "linkedin" : "email";
      const subject = channel === "email" && typeof o.subject === "string" ? strip(o.subject) : undefined;
      const waitDays = typeof o.waitDays === "number" && o.waitDays >= 0
        ? Math.min(30, Math.round(o.waitDays))
        : (clean.length === 0 ? 0 : 3);
      clean.push({ step: clean.length + 1, channel, waitDays: clean.length === 0 ? 0 : waitDays, subject, body });
      if (clean.length >= 4) break;
    }
    return clean;
  } catch (e) {
    console.warn("[companion] generateSequence failed:", e instanceof Error ? e.message : e);
    return [];
  }
}
