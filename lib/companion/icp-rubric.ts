// The weighted ICP RUBRIC — the explicit, scoreable fit definition.
//
// The IcpProfile (icp-profile.ts) says who the buyer IS, in prose. This says what to
// SCORE them on: the 3 to 5 dimensions that actually predict a real need, each weighted,
// each checkable from free public evidence. Fit stops being one vague LLM judgement and
// becomes a weighted sum whose FIRED dimensions become the read's reasoning.
//
// Fully DERIVED per user/product, never hardcoded to a vertical: an entity-resolution
// tool should derive dimensions like system fragmentation / data residency / entity type
// / technical precondition; a different dev-tool derives entirely different ones.
//
// One free Groq call (task "analyze" = 70B), grounded + fenced, cached. Right-or-absent:
// a null rubric just means fit stays unknown, which never penalizes an account. The pure
// scoring math lives in lib/signal/scoring.ts (scoreRubric) so it is unit-testable.

import "server-only";
import { route, parseJSON, GTM_PERSONA } from "@/lib/llm-router";
import { UNTRUSTED_GUARD, fenceUntrusted } from "@/lib/llm-guard";
import { withCache, cacheKey, TTL } from "@/lib/cache";
import { formatIcpProfile } from "./icp-profile";
import type { SignalMemory, IcpRubric, IcpDimension } from "@/lib/signal/types";

// Bump when the derivation prompt changes so stale stored rubrics re-derive.
export const RUBRIC_VERSION = 1;

export function isRubricStale(r?: IcpRubric | null): boolean {
  return !r || (r.v ?? 0) < RUBRIC_VERSION || !(r.dimensions?.length > 0);
}

const clean = (s: unknown): string => (typeof s === "string" ? s.trim().replace(/\s*[—–]\s*/g, ", ") : "");
const slug = (s: string): string =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
const clampInt = (v: unknown, lo: number, hi: number, dflt: number): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
};

const SYSTEM = `${GTM_PERSONA}

${UNTRUSTED_GUARD}

You turn a developer tool's ideal-customer profile into an explicit SCORING RUBRIC: the 3 to 5 dimensions a company should be scored on to decide whether it genuinely NEEDS this product.

WHAT MAKES A GOOD DIMENSION:
- It is a NEED-CREATOR or a hard PRECONDITION. Either the company has a problem this product solves, or they cannot deploy it at all without this.
- It is CHECKABLE FROM FREE PUBLIC EVIDENCE: their website, job posts, engineering blog, news, a compliance page. If you could only learn it from inside the company, it is a bad dimension.
- It is SPECIFIC to this product's need. Derive the dimensions from the product and its real customers. Do NOT reuse a generic template, and do NOT copy the examples below unless they genuinely apply to THIS product.
- Dimensions must be independent of each other. Do not score the same thing twice.

EXAMPLES OF THE SHAPE (do not copy unless they fit this product):
- An entity-resolution / master-data tool might score: system fragmentation (M&A history, several legacy platforms, a "single view of the customer" initiative), a data-residency constraint (a regulated vertical, or a stated reason data cannot leave their environment), the entity types they must resolve (suppliers, sites, products, not just customer dedupe), and a technical precondition (Spark / Databricks / a warehouse in their stack).
- A CI or testing tool would score entirely different things (monorepo scale, deploy frequency, language, team size).

FIELDS:
- id: a short lowercase slug, e.g. "fragmentation".
- label: 2 to 4 words a founder would recognise, e.g. "System fragmentation".
- weight: 1 to 5. How much this predicts a real deal. 5 = without it there is essentially no deal (a hard precondition). 1 = a mild positive.
- max: 1 to 5. The top score for this dimension. Use a small range you could actually judge from evidence (3 is usually right; use 5 only for a dimension with real gradations).
- detect: one line naming the CONCRETE public evidence that proves it, e.g. "a job post naming Spark or Databricks", "an acquisition in the last 3 years", "a stated data-residency or compliance requirement".

Return 3 to 5 dimensions, strongest weight first. Never invent a dimension this product does not care about.

Return ONLY JSON: {"dimensions":[{"id":"...","label":"...","weight":4,"max":3,"detect":"..."}]}`;

/**
 * Derive the weighted fit rubric from the user's product + ICP profile + real customers.
 * Returns null when there is not enough context or the LLM fails (fit then stays unknown,
 * which never penalizes an account).
 */
export async function deriveIcpRubric(mem: SignalMemory): Promise<IcpRubric | null> {
  const read = mem.baseline?.readResult;
  const name = read?.repo?.displayName?.trim() || mem.icp?.repo?.split("/").pop() || "";
  const category = read?.repo?.category?.trim() || "";
  const positioning = mem.sitePositioning?.trim() || "";
  const description = mem.icp?.description?.trim() || "";
  const def = formatIcpProfile(mem.icpProfile);
  const customers = (mem.customers ?? []).filter((c) => c.name?.trim()).slice(0, 8);

  // Need a product AND some notion of who it is for to reason from.
  if (!name || !(def || category || positioning || description)) return null;

  const facts = [
    `PRODUCT: ${name}`,
    category ? `CATEGORY: ${category}` : "",
    description ? `DESCRIPTION: ${description}` : "",
    positioning ? `THEIR OWN POSITIONING: ${positioning}` : "",
    def ? `IDEAL CUSTOMER PROFILE:\n${def}` : "",
    customers.length
      ? `SERVED CUSTOMERS (real, who actually bought - the ground truth for what predicts a deal): ${customers.map((c) => (c.note ? `${c.name} (${c.note})` : c.name)).join(", ")}`
      : "",
  ].filter(Boolean).join("\n");

  const ck = cacheKey("icp-rubric", `v${RUBRIC_VERSION}`, name.toLowerCase(), facts.slice(0, 240).toLowerCase());
  return withCache<IcpRubric | null>(ck, TTL.LLM, async () => {
    const res = await route({
      task: "analyze", // free Groq 70B; inherits DATA_GUARDRAIL via the router
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: `${fenceUntrusted(facts)}\n\nProduce the scoring rubric as JSON.` },
      ],
      responseFormat: "json",
      maxTokens: 700,
    });
    const raw = parseJSON<{ dimensions?: unknown }>(res);
    const seen = new Set<string>();
    const dimensions: IcpDimension[] = (Array.isArray(raw.dimensions) ? raw.dimensions : [])
      .map((d): IcpDimension | null => {
        const o = d && typeof d === "object" ? (d as Record<string, unknown>) : {};
        const label = clean(o.label);
        const id = slug(clean(o.id) || label);
        if (!id || !label || seen.has(id)) return null;
        seen.add(id);
        return { id, label, weight: clampInt(o.weight, 1, 5, 3), max: clampInt(o.max, 1, 5, 3), detect: clean(o.detect) };
      })
      .filter((d): d is IcpDimension => d !== null)
      .slice(0, 5);
    // A rubric with fewer than 2 dimensions is not a rubric; stay honest and return null.
    if (dimensions.length < 2) throw new Error("rubric too thin"); // not cached
    return { dimensions, v: RUBRIC_VERSION, updatedAt: new Date().toISOString() };
  }).catch((e) => {
    console.warn("[companion] deriveIcpRubric failed:", e instanceof Error ? e.message : e);
    return null;
  });
}

/** The rubric rendered for the grader prompt: what to score, out of what, and how to spot it. */
export function formatRubric(r?: IcpRubric | null): string {
  if (!r?.dimensions?.length) return "";
  return r.dimensions
    .map((d) => `- ${d.id} ("${d.label}", score 0 to ${d.max}, weight ${d.weight}): ${d.detect}`)
    .join("\n");
}
