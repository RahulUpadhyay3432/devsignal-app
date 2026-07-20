import "server-only";

// Retrieve the most relevant case studies for a situation. Semantic (cosine over
// precomputed corpus vectors) when an embedding key + seeded vectors exist;
// otherwise deterministic tag/keyword overlap. Always returns real, sourced cases
// or an empty list — never invents one.

import { createHash } from "crypto";
import { CASE_STUDIES, type CaseStudy } from "./case-studies";
import { embedText, cosine, type Embedding } from "./embeddings";
import { withCache, cacheKey, TTL } from "@/lib/cache";
import EMB from "./case-embeddings.json";

// Shape of case-embeddings.json: { _model: string, vectors: { [id]: number[] } }.
// Empty {} until the dev seed route runs with a key — then the semantic path lights up.
const EMBEDDINGS = EMB as { _model?: string; vectors?: Record<string, number[]> };

// Guarded + cached query embedding. Embeds the query with the CORPUS's own model
// (EMBEDDINGS._model), so semantic search stays live regardless of which provider key
// is present — without this, adding an OpenAI key would silently produce query vectors
// that mismatch the Jina-seeded corpus and drop every caller to keyword matching. The
// result is cached by a hash of the situation (TTL.JINA) so repeated identical
// retrievals (chat, overview, orchestrate) do not re-embed; a mismatch/null is thrown
// inside the cache fn so it is never cached.
async function embedQuery(situation: string): Promise<Embedding | null> {
  const corpusModel = EMBEDDINGS._model;
  if (!corpusModel) return null; // no corpus vectors seeded
  const norm = situation.replace(/\s+/g, " ").trim().slice(0, 8000);
  if (!norm) return null;
  const h = createHash("sha1").update(norm).digest("hex").slice(0, 16);
  try {
    return await withCache(cacheKey("qembed", corpusModel, h), TTL.JINA, async () => {
      const e = await embedText(norm, corpusModel); // pin the corpus model so the query always matches
      if (!e || e.model !== corpusModel) throw new Error("embed-miss"); // do not cache a mismatch/null
      return e;
    });
  } catch {
    return null;
  }
}

const STOP = new Set(["the", "a", "an", "and", "or", "for", "to", "of", "in", "on", "with", "your", "our", "their", "is", "are", "it", "they", "you", "we", "that", "this", "into", "from", "by", "at", "as", "be"]);

function tokens(s: string): string[] {
  return (s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
}

// Deterministic relevance: token overlap of the situation with a case's tags/space/
// summary, plus a challenge nudge. Overlap is weighted so that real per-situation tokens
// can differentiate WITHIN a challenge pool: previously a flat +4 challenge boost swamped
// a 0-2 overlap, so every same-challenge account collapsed to one case (stable-sort
// order). Now each shared token is worth 2 and the exact-challenge match is +3, so strong
// overlap (2+ tokens) can outrank a bare challenge match while a weak/no-overlap case
// still keeps challenge priority. The challenge stays the dominant single factor, just no
// longer the ONLY one. (The semantic path, used by the main analysis surfaces, is unaffected.)
function tagScore(situation: string, challenge: string | undefined, c: CaseStudy): number {
  const qt = new Set(tokens(situation));
  const hay = new Set([...c.tags, ...tokens(c.space), ...tokens(c.summary), c.challenge, c.motion.toLowerCase()].flatMap((t) => tokens(t)));
  let overlap = 0;
  for (const t of hay) if (qt.has(t)) overlap += 1;
  let score = overlap * 2;
  if (challenge && c.challenge === challenge) score += 3;        // exact challenge fit (strong, not absolute)
  if (challenge && c.tags.includes(challenge)) score += 1;        // secondary challenge fit
  return score;
}

export async function retrieveCaseStudies(
  situation: string,
  opts: { k?: number; challenge?: string; deterministic?: boolean; motion?: string[] } = {},
): Promise<CaseStudy[]> {
  const k = opts.k ?? 3;
  if (!situation.trim()) return [];

  // MOTION FILTER: when the caller knows the account's GTM motion (e.g. an enterprise
  // OSS adopter), restrict the pool to motion-appropriate cases BEFORE ranking. This is
  // the real fix for the enterprise-OSS-fork -> consumer-PLG-Airtable mismatch: motion
  // was previously only a weak token, never a gate, and the semantic path ignored it.
  // If the filter would empty the pool, fall back to the full corpus (never return junk).
  const motionSet = opts.motion?.length ? new Set(opts.motion) : null;
  const pool = motionSet ? CASE_STUDIES.filter((c) => motionSet.has(c.motion)) : CASE_STUDIES;
  const corpus = pool.length ? pool : CASE_STUDIES;

  // Semantic path: only when we have a query embedding AND corpus vectors from the
  // SAME model. Skipped when the caller wants a network-free deterministic result
  // (e.g. the fast, no-LLM accounts list) so we never add an embedding round-trip.
  const vectors = EMBEDDINGS.vectors;
  if (!opts.deterministic && vectors && Object.keys(vectors).length > 0) {
    const q = await embedQuery(situation);
    if (q && q.model === EMBEDDINGS._model) {
      const ranked = corpus
        .map((c) => ({ c, score: vectors[c.id] ? cosine(q.vector, vectors[c.id]) : -1 }))
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, k)
        .map((r) => r.c);
      if (ranked.length) return ranked;
    }
  }

  // Deterministic fallback: tag/keyword overlap + challenge boost.
  return corpus
    .map((c) => ({ c, score: tagScore(situation, opts.challenge, c) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((r) => r.c);
}

// Deterministic mapping from an account's evidence to the GTM motions whose precedents
// fit it. An enterprise OSS adopter (engaged your repo) should learn from open-source
// conversion / community / content plays, NOT consumer self-serve PLG or sales-led. No
// LLM. Returns undefined (no constraint) when the evidence does not imply a motion.
export function precedentMotions(evidence: { kind?: string; source?: string }[] | undefined): string[] | undefined {
  const ev = evidence ?? [];
  const engagedOurRepo = ev.some((e) => e.kind === "engagement" && !(e.source || "").endsWith(":competitor"));
  if (engagedOurRepo) return ["oss-conversion", "community", "content"];
  return undefined; // hiring / competitor / outbound-fit: let challenge + semantics decide
}

// One compact metric/stage/timeline line for a case, or "" when there is no
// structured data. Shared so every prompt renders the precedent the same way.
export function caseContextLine(c: CaseStudy): string {
  const bits: string[] = [];
  if (c.stage) bits.push(`Stage: ${c.stage}`);
  const m = c.metrics;
  if (m) {
    if (m.northStar) bits.push(`Metric: ${m.northStar}`);
    if (m.before && m.after) bits.push(`${m.before} to ${m.after}`);
    else if (m.after) bits.push(m.after);
    if (m.benchmark) bits.push(`Benchmark: ${m.benchmark}`);
  }
  if (c.timeline?.duration) bits.push(`Took: ${c.timeline.duration}`);
  return bits.join(". ");
}

// Compact block for prompt injection — names the company, the stage, the play, the
// result + real numbers, how long it took, and the source so the model can cite it.
export function formatCaseStudies(cases: CaseStudy[]): string {
  if (!cases.length) return "";
  return cases
    .map((c) => {
      const ctx = caseContextLine(c);
      return `- ${c.company} (${c.space}) — ${c.challenge}. Play: ${c.play} Result: ${c.outcome}${ctx ? ` [${ctx}]` : ""} Source: ${c.sourceUrl}`;
    })
    .join("\n");
}
