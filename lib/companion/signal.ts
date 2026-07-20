// Companion auto signal detection.
// Given a target company (and the user's tool, for relevance), find ONE real, recent,
// specific signal about that company via web search, grounded in a real source link.
// Mirrors lib/read/enrich.ts: parallel serperSearch -> candidates by index -> one Haiku
// selection call -> honest fallback. Never invents a signal.

import { route, GTM_PERSONA } from "@/lib/llm-router";
import { serperSearch } from "@/lib/providers/serper";

export type SignalType = "funding" | "hiring" | "launch" | "engineering";

export interface DetectedSignal {
  found: boolean;
  /** One-line signal statement, written from the real snippet. */
  signal: string;
  /** The real link the signal came from (mapped by index). */
  sourceUrl: string;
  signalType: SignalType | "";
  /** Verifiable date/period; "" = UNKNOWN (the UI renders "date unknown"). */
  date: string;
  /** Honest reason when found=false. */
  note: string;
}

const SIGNAL_TYPES: SignalType[] = ["funding", "hiring", "launch", "engineering"];

// Priority order: funding -> hiring -> launch -> engineering. The recency-sensitive
// queries (funding, launch) carry a Google "tbs" past-year filter so a years-old
// article (e.g. a 2019 raise) is excluded at the source, not relied on post-hoc.
function buildQueries(company: string): { type: SignalType; query: string; tbs?: string }[] {
  const c = `"${company}"`;
  return [
    { type: "funding", query: `${c} (raised OR funding OR "Series A" OR "Series B" OR "Series C")`, tbs: "qdr:y" },
    { type: "hiring", query: `${c} (hiring OR careers OR "open role" OR "now hiring") engineer` },
    { type: "launch", query: `${c} (launches OR announces OR introducing OR "now available")`, tbs: "qdr:y" },
    { type: "engineering", query: `${c} engineering blog OR "how we built" OR "migrated to"` },
  ];
}

interface Candidate {
  type: SignalType;
  url: string;
  title: string;
  snippet: string;
  date: string;
}

const NONE = (note: string): DetectedSignal => ({
  found: false,
  signal: "",
  sourceUrl: "",
  signalType: "",
  date: "",
  note,
});

function isSignalType(v: unknown): v is SignalType {
  return typeof v === "string" && (SIGNAL_TYPES as string[]).includes(v);
}

// The selector model (Anthropic) sometimes wraps the JSON in a code fence AND adds a
// trailing prose paragraph, which defeats a whole-string JSON.parse. Extract the first
// balanced {...} object instead — quote-aware so braces inside strings don't fool it.
export function extractFirstJsonObject<T>(content: string): T | null {
  const start = content.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = start; i < content.length; i++) {
    const ch = content[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(content.slice(start, i + 1)) as T;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * Detect one real, recent, specific signal about `company`, preferring signals relevant
 * to `userTool`'s category. Returns found=false honestly when nothing qualifies.
 */
export async function detectSignal(company: string, userTool: string, serperKey?: string): Promise<DetectedSignal> {
  if (!serperKey) return NONE("No search key configured, can't auto-detect a signal.");

  // ── Gather candidates (parallel, deduped by URL) ───────────────────────────
  const seen = new Set<string>();
  const candidates: Candidate[] = [];

  await Promise.allSettled(
    buildQueries(company).map(async ({ type, query, tbs }) => {
      try {
        const res = await serperSearch(query, serperKey, { num: 6, ...(tbs ? { tbs } : {}) });
        for (const r of res.organic ?? []) {
          if (!r.link || seen.has(r.link)) continue;
          seen.add(r.link);
          candidates.push({
            type,
            url: r.link,
            title: (r.title || "").slice(0, 160),
            snippet: (r.snippet || "").slice(0, 280),
            date: r.date ?? "",
          });
        }
      } catch {
        /* skip this query */
      }
    }),
  );

  if (!candidates.length) return NONE(`No recent public signal found for ${company}.`);

  // ── Select the single best signal (one Haiku call, grounded by index) ──────
  const sys = `${GTM_PERSONA}

You find ONE buying signal about a target company from real search results, for a founder selling a specific tool. You return JSON only.

RULES, apply strictly:
1. SPECIFIC EVENT, not evergreen. A signal is a concrete, recent event: a SPECIFIC funding round, a NAMED recently-opened role, a SPECIFIC product launch, or a SPECIFIC engineering/migration post. A generic careers page, an about page, a homepage, or "they hire engineers" in general is NOT a signal. If only generic or evergreen items exist, return {"found": false, "reason": "..."}. A real-but-generic signal is worse than an honest no-signal.
2. RELEVANCE to the tool. Prefer the signal most relevant to what the founder sells (a reliability/observability tool prefers an outage, scaling, or migration event; a payments tool prefers a market-expansion or launch event; a data tool prefers a data-platform build, and so on). A strong general signal is acceptable only if no tool-relevant one exists.
3. RECENCY HONESTY. Only use temporal words ("just", "recently", "now") if the candidate carries a verifiable recent date. Otherwise write the signal flatly ("Company raised a Series B", never "just raised"). If you cannot verify an item is recent, prefer rejecting it over presenting it as fresh.
4. GROUNDING. Pick ONLY from the listed candidates. Reject any item not actually about THIS company (coincidental name match). Never embellish beyond the snippet. The "date" field is a verifiable date or period ONLY (e.g. "March 2025", "Q1 2026"); leave it "" if the candidate gives no verifiable date.
5. PUNCTUATION, hard rule: never use an em-dash or an en-dash in the "signal" or "reason" text. No "—", no "–". Use a comma, a period, or rephrase instead.

Output the JSON object and nothing else. No code fences, no commentary before or after. Exactly one of:
{"index": <number>, "signal": "one concrete line about the company's event", "signalType": "funding|hiring|launch|engineering", "date": "<verifiable date/period or empty>"}
{"found": false, "reason": "one honest sentence on why nothing qualifies"}`;

  const user = `FOUNDER'S TOOL: ${userTool}
TARGET COMPANY: ${company}

CANDIDATES (choose by index; "date" shown is the result's own date if any):
${candidates.map((c, i) => `[${i}] (${c.type}${c.date ? `, dated ${c.date}` : ", no date"}) ${c.title}: ${c.snippet}`).join("\n")}`;

  try {
    const resp = await route({
      task: "synthesize",
      messages: [
        { role: "system", content: sys },
        { role: "user", content: user },
      ],
      responseFormat: "json",
      maxTokens: 900,
      config: { preferredProvider: "anthropic" },
    });

    const parsed = extractFirstJsonObject<{
      index?: number;
      signal?: string;
      signalType?: string;
      date?: string;
      found?: boolean;
      reason?: string;
    }>(resp.content);

    if (!parsed) return NONE(`Couldn't read the signal for ${company} this run.`);

    if (parsed.found === false) {
      return NONE(parsed.reason?.trim() || `No specific recent signal found for ${company}.`);
    }

    const idx = Number(parsed.index);
    const picked = Number.isInteger(idx) ? candidates[idx] : undefined;
    const signal = (parsed.signal ?? "").trim();
    if (!picked || !signal) {
      return NONE(`No specific recent signal found for ${company}.`);
    }

    // Date is verifiable only: the LLM's extracted date, else the result's own date. "" = unknown.
    const llmDate = (parsed.date ?? "").trim();
    const date = llmDate || picked.date || "";
    const signalType = isSignalType(parsed.signalType) ? parsed.signalType : picked.type;

    return { found: true, signal, sourceUrl: picked.url, signalType, date, note: "" };
  } catch {
    return NONE(`Couldn't read the signal for ${company} this run.`);
  }
}
