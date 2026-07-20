import "server-only";

// Text embeddings for the case-study retriever. Uses OpenAI when OPENAI_API_KEY is
// set, else Jina when JINA_API_KEY is set, else returns null (the retriever then
// falls back to deterministic tag matching). Model is returned so the retriever
// only does cosine math when the query and the corpus used the SAME model.

import { fetchWithRetry } from "@/lib/fetch-retry";

export interface Embedding { vector: number[]; model: string }

const OPENAI_MODEL = "text-embedding-3-small"; // 1536 dims
const JINA_MODEL = "jina-embeddings-v3";       // 1024 dims

// The model embedText WOULD use given the current keys — lets the seed route decide
// which cached vectors are still valid without making a call first. null = no key.
export function expectedEmbedModel(): string | null {
  if (process.env.OPENAI_API_KEY) return OPENAI_MODEL;
  if (process.env.JINA_API_KEY) return JINA_MODEL;
  return null;
}

// `preferModel` pins which model to embed with, so a query can MATCH a corpus that was
// embedded with a specific model (e.g. always Jina for the Jina-seeded case corpus) even
// when a different provider key is also present. Without it, an added OpenAI key would
// silently produce query vectors that mismatch the Jina corpus and disable semantic search.
export async function embedText(text: string, preferModel?: string): Promise<Embedding | null> {
  const input = text.replace(/\s+/g, " ").trim().slice(0, 8000);
  if (!input) return null;

  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey && preferModel !== JINA_MODEL) {
    try {
      const res = await fetchWithRetry("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: { Authorization: `Bearer ${openaiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: OPENAI_MODEL, input }),
      });
      if (res.ok) {
        const d = await res.json();
        const v = d?.data?.[0]?.embedding;
        if (Array.isArray(v)) return { vector: v, model: OPENAI_MODEL };
      }
    } catch { /* fall through */ }
  }

  const jinaKey = process.env.JINA_API_KEY;
  if (jinaKey && preferModel !== OPENAI_MODEL) {
    try {
      const res = await fetchWithRetry("https://api.jina.ai/v1/embeddings", {
        method: "POST",
        headers: { Authorization: `Bearer ${jinaKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: JINA_MODEL, input: [input] }),
      });
      if (res.ok) {
        const d = await res.json();
        const v = d?.data?.[0]?.embedding;
        if (Array.isArray(v)) return { vector: v, model: JINA_MODEL };
      }
    } catch { /* fall through */ }
  }

  return null;
}

export function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length) return -1;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (na === 0 || nb === 0) return -1;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

// A readable phrase for the GTM motion, so the embedding carries motion meaning (an
// enterprise-OSS fork should retrieve open-source-to-enterprise plays, not consumer PLG).
export function motionPhrase(motion?: string): string {
  switch (motion) {
    case "oss-conversion": return "open-source adoption converting to paid or enterprise";
    case "PLG": return "product-led self-serve growth";
    case "sales-led": return "sales-led enterprise";
    case "community": return "community-led";
    case "content": return "content-led and education";
    default: return motion || "";
  }
}

// The canonical text we embed for a case study (kept in sync with the seed route).
// Motion + stage + the north-star metric + benchmark + duration are appended so semantic
// retrieval keys on motion-fit + stage/metric-relevant precedents (a "fix activation at
// seed" query surfaces seed-stage activation cases; an OSS-fork query surfaces OSS plays).
export function caseStudyText(c: {
  company: string; space: string; challenge: string; summary: string; play: string; outcome: string;
  motion?: string;
  stage?: string;
  metrics?: { northStar?: string; before?: string; after?: string; benchmark?: string };
  timeline?: { duration?: string };
}): string {
  const motion = c.motion ? ` GTM motion: ${motionPhrase(c.motion)}.` : "";
  const stage = c.stage ? ` Stage: ${c.stage}.` : "";
  const m = c.metrics;
  const metric = m
    ? ` Metric: ${[m.northStar, m.before && m.after ? `${m.before} to ${m.after}` : m.after, m.benchmark].filter(Boolean).join(". ")}.`
    : "";
  const dur = c.timeline?.duration ? ` Took: ${c.timeline.duration}.` : "";
  return `${c.company} — ${c.space}. Challenge: ${c.challenge}.${motion}${stage} ${c.summary} ${c.play} ${c.outcome}${metric}${dur}`;
}
