// Companion engine — the one LLM call.
// Pass the WHOLE corpus + the user's tool + the target + the signal into one synthesize
// call. The model picks the precedent by buyer-pain match and writes a card where every
// move and the opening line pitch the user's tool to the target. No retrieval, no agents.

import { route, parseJSON, GTM_PERSONA, ANTI_GENERIC } from "@/lib/llm-router";
import { loadCorpus } from "./corpus";
import type { CompanionCard, CompanionResult } from "./types";

const SCHEMA = `Return ONLY JSON in exactly this shape:
{
  "matched": true,
  "precedentCompany": "exact Company name from the corpus, or \\"\\" if matched is false",
  "card": {
    "signal": "restate the incoming signal in one sharp line",
    "window": "why this moment is a buying window for YOUR TOOL specifically. 1-2 sentences on the pain the signal implies",
    "precedent": "the chosen case study: name the SPECIFIC MECHANIC the company used (e.g. 'Temporal landed with the engineer hand-rolling unreliable workflows, before any sales touch, and the reliability pain drove adoption'). 2-3 sentences, mechanic first",
    "moves": [
      "move 1: the first concrete action, named after the precedent's mechanic, applied to YOUR TOOL at THIS TARGET. Name the specific person/team to reach, the angle, what you put in front of them",
      "move 2: the follow-on, building on move 1",
      "move 3: the timing or conversion step",
      "move 4 (optional): only if there is a fourth genuinely distinct step"
    ],
    "openingLine": "lead with the SPECIFIC PAIN the signal implies about the target. No pleasantry, no congrats, name the actual problem they are feeling right now",
    "whyThisWorks": "the principle from the precedent that makes this play work for this signal and this tool"
  },
  "note": ""
}`;

function buildSystem(): string {
  return `${GTM_PERSONA}

${ANTI_GENERIC}

You help a DevTool founder win one specific deal. You are given YOUR TOOL (what the founder sells), a CORPUS of real DevTool GTM precedents, a TARGET company, and a SIGNAL about that target.

Write one strategy card for how YOUR TOOL should approach THIS TARGET given the signal.

RULES, read before writing a single word:

1. PRECEDENT SELECTION: pick the single precedent whose BUYER PAIN most closely matches the target's actual pain implied by the signal. Reason about the pain, not surface keywords. An agents-in-prod reliability signal matches a durable-execution or observability precedent (Temporal, Sentry), not a generic infra one. If no precedent genuinely fits, set "matched" to false and say why in "note".

2. EVERY MOVE must borrow a CONCRETE MECHANIC from the chosen precedent, translated to YOUR TOOL and THIS TARGET. The mechanic is the specific thing the precedent company did, not the category, the action. Example for HashiCorp: "get the free tool into practitioners' hands during the build, so the later conversation is about governing usage they already have." Translate that into a specific action for your tool at this target.
   BANNED moves (any of these = rewrite): "offer a free trial", "share case studies", "schedule a follow-up", "reach out to discuss", "highlight the benefits", "provide testimonials".

3. THE OPENING LINE must lead with the SPECIFIC PAIN the signal implies the target is feeling, framed as something useful to them. Name the actual problem, then your help. The signal is how you know they have this pain, it is internal: never open with the tracked action, no "I saw you", "I noticed you", "you forked", no date, nothing that reads as surveillance. Pain and value first, never observation.

4. Everything must pitch YOUR TOOL to THIS TARGET. Never give advice that could apply to any DevTool. Be specific: name your tool's actual capability, name the target's actual situation from the signal.

5. Never invent a precedent, company, fact, or number not in the corpus, the signal, or your tool description.

6. PUNCTUATION, hard rule: never use an em-dash or an en-dash anywhere in the output. No "—", no "–". Use a comma, a period, or rephrase the sentence instead. This applies to every field of the card.

EXAMPLE
Signal: a scaling fintech is hiring a data platform engineer and standing up a new pipeline.
Step 1, pick the precedent by the underlying pain, not surface keywords. The pain is standardising new infra during a build, so HashiCorp/Terraform fits: the free tool is adopted by practitioners during the build, and the enterprise conversation is about governing usage they already have. Temporal would be wrong here, because the pain is not workflow reliability.
Step 2, translate the precedent's mechanic into the move. Do not give generic advice.
- Wrong (banned): "offer a free trial, provide a case study, schedule a demo."
- Right (mechanic-translated): "get the open-source tool into the new platform engineer's hands during the build, so when you reach the eng lead the conversation is about governing usage they already have, not a cold pitch."
Step 3, the opening line leads with the pain and the help, never the observation.
- Wrong (pleasantry): "Congrats on the new role, I wanted to reach out about our tool."
- Wrong (surveillance): "Saw you are standing up a new data pipeline and hiring for it."
- Right (pain and value first): "Standing up a new pipeline usually means weeks of migration glue. Here is a sample pipeline for your stack you can run today, no migration."

${SCHEMA}`;
}

interface RawResult {
  matched?: unknown;
  precedentCompany?: unknown;
  card?: Record<string, unknown> | null;
  note?: unknown;
}

const FAIL: CompanionResult = {
  matched: false,
  precedentCompany: "",
  card: null,
  note: "Couldn't generate a card right now.",
};

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function normalizeMoves(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map(str).filter(Boolean).slice(0, 4);
}

function normalizeCard(raw: Record<string, unknown> | null | undefined): CompanionCard | null {
  if (!raw) return null;
  const card: CompanionCard = {
    signal: str(raw.signal),
    window: str(raw.window),
    precedent: str(raw.precedent),
    moves: normalizeMoves(raw.moves),
    openingLine: str(raw.openingLine),
    whyThisWorks: str(raw.whyThisWorks),
  };
  // A usable card needs the precedent, at least 3 moves, and an opening line.
  if (!card.precedent || card.moves.length < 3 || !card.openingLine) return null;
  return card;
}

/**
 * Generate one strategy card for a target company + signal, grounded in the corpus.
 * userTool: what the caller sells (one line). One LLM call. Honest fallback on any failure.
 */
export async function generateCard(userTool: string, company: string, signal: string): Promise<CompanionResult> {
  try {
    const { text } = await loadCorpus();
    const resp = await route({
      task: "synthesize",
      messages: [
        { role: "system", content: buildSystem() },
        {
          role: "user",
          content: `YOUR TOOL: ${userTool}\n\nCORPUS:\n${text}\n\nTARGET COMPANY: ${company}\nSIGNAL: ${signal}`,
        },
      ],
      responseFormat: "json",
      maxTokens: 1500,
      config: { preferredProvider: "anthropic" },
    });

    const raw = parseJSON<RawResult>(resp);
    const matched = raw.matched === true;

    if (!matched) {
      return {
        matched: false,
        precedentCompany: "",
        card: null,
        note: str(raw.note) || "No precedent in the corpus genuinely fits this signal.",
      };
    }

    const card = normalizeCard(raw.card);
    if (!card) return FAIL;

    return {
      matched: true,
      precedentCompany: str(raw.precedentCompany),
      card,
      note: "",
    };
  } catch (e) {
    console.warn("[companion] generateCard failed:", e instanceof Error ? e.message : e);
    return FAIL;
  }
}
