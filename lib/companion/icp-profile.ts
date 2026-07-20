// Derive a structured ICP profile from the user's OWN product — the "smart ICP"
// that powers product-derived OUTBOUND. Fully generic: everything comes from THEIR
// read + positioning + competitors + keywords, NO per-company constants. One free
// Groq call (task "analyze" = 70B), grounded + fenced, cached on memory. Right-or-
// absent: an empty profile just means outbound falls back to customers / competitor
// adopters. No em-dashes.

import "server-only";
import { route, parseJSON, GTM_PERSONA } from "@/lib/llm-router";
import { UNTRUSTED_GUARD, fenceUntrusted } from "@/lib/llm-guard";
import { competitorRepoToName } from "@/lib/signal/community-listen";
import { withCache, cacheKey, TTL } from "@/lib/cache";
import type { SignalMemory, IcpProfile } from "@/lib/signal/types";

// Bump when the derivation prompt changes so stale stored profiles re-derive. v2 =
// data-need-based + customer-anchored (was category-based, which mis-defined the ICP).
export const PROFILE_VERSION = 2;

// A profile should be re-derived if it is missing or was built by an older prompt.
export function isProfileStale(p?: IcpProfile | null): boolean {
  return !p || (p.v ?? 1) < PROFILE_VERSION;
}

const clean = (s: unknown): string => (typeof s === "string" ? s.trim().replace(/\s*[—–]\s*/g, ", ") : "");
const cleanArr = (v: unknown, cap: number): string[] =>
  (Array.isArray(v) ? v : []).map((x) => clean(x)).filter(Boolean).slice(0, cap);

const SYSTEM = `${GTM_PERSONA}

${UNTRUSTED_GUARD}

You are given a developer tool's own product information AND the real customers it has already won. Produce its IDEAL CUSTOMER PROFILE for OUTBOUND targeting, grounded in BOTH (never invent unrelated facts).

CRITICAL FRAMING: describe the ideal customer by the NEED that makes them a buyer and by the FIRMOGRAPHIC SHAPE of the real served customers, NOT by the product's own category. A buyer is defined by the problem they have, not by being "a company like this product". Example: a data-replication / CDC tool is NOT bought by "data-infra companies"; it is bought by companies that MOVE A LOT OF OPERATIONAL DATA and need it for analytics, across ANY sector (consumer, fintech, edtech, marketplace). Look hard at the SERVED CUSTOMERS to infer the real common thread: their sectors, their scale, their data intensity. If the served customers are consumer / fintech / edtech companies, the ICP is data-intensive companies of that shape, NOT companies in the product's own technical category.

Return the:
- whoFor: one or two lines describing the ideal customer by their NEED + firmographic shape, anchored to the served customers. Name the conditions that create the need (scale, data volume, analytics). Do NOT describe them as companies in the product's own category.
- buyer: the role that buys or champions it (e.g. Head of Data, Data Platform, Analytics Engineering).
- techStack: the technologies the product works with / sits next to AND the tech PRECONDITIONS a company must have to NEED it (the operational databases they run, the warehouse/lakehouse, the streaming/ETL tools). Concrete names only. Do NOT include the product's own implementation language (Go, TypeScript, Rust) unless that language itself defines who buys it.
- useCases: 2 to 4 concrete jobs the product is hired for.
- competitors: the tools a buyer would weigh it against (include any given, add obvious ones only if clearly implied).
- painPoints: 2 to 4 specific pains it removes (cost, ops burden, speed, lock-in).
- searchSeeds: 4 to 6 WEB SEARCH QUERIES that surface REAL companies matching this NEED. Good seeds name a sector + scale + need, a technology, a competitor, or a use case, e.g. "<sector> companies with millions of users", "companies using <tech>", "<competitor> alternatives", "<use case> companies". Specific enough to return real companies, never generic ("software companies").

Return ONLY JSON: {"whoFor":"...","buyer":"...","techStack":["..."],"useCases":["..."],"competitors":["..."],"painPoints":["..."],"searchSeeds":["..."]}`;

/**
 * Derive the ICP profile from the user's product. Returns null when there is not
 * enough product context (no baseline read) or the LLM fails.
 */
export async function deriveIcpProfile(mem: SignalMemory): Promise<IcpProfile | null> {
  const read = mem.baseline?.readResult;
  const name = read?.repo?.displayName?.trim() || mem.icp?.repo?.split("/").pop() || "";
  const category = read?.repo?.category?.trim() || "";
  const language = read?.repo?.language?.trim() || "";
  const positioning = mem.sitePositioning?.trim() || "";
  const description = mem.icp?.description?.trim() || "";
  const keywords = (mem.icp?.keywords ?? []).slice(0, 10);
  const competitors = (mem.icp?.competitorRepos ?? []).map(competitorRepoToName).filter(Boolean);
  const headline = read?.diagnosis?.headline?.trim() || "";
  const insight = read?.mentionInsight?.trim() || read?.diagnosis?.oneLiner?.trim() || "";
  // The real customers are the GROUND TRUTH of who buys: they anchor the ICP to the
  // actual firmographic shape (sector/scale) instead of the product's own category.
  const customers = (mem.customers ?? []).filter((c) => c.name?.trim()).slice(0, 8);

  // Need at least a name + (category or positioning or description) to reason from.
  if (!name || !(category || positioning || description)) return null;

  const facts = buildFacts({ name, category, language, description, positioning, headline, insight, keywords, competitors, customers });
  return runProfile(facts, competitors);
}

// Build the grounded FACTS block fed to the derivation prompt. Shared by the mem path
// (deriveIcpProfile) and the stateless path (deriveIcpProfileFromInputs).
function buildFacts(f: {
  name: string; category?: string; language?: string; description?: string; positioning?: string;
  headline?: string; insight?: string; keywords?: string[]; competitors?: string[];
  customers?: { name: string; note?: string }[];
}): string {
  const customers = (f.customers ?? []).filter((c) => c.name?.trim()).slice(0, 8);
  return [
    `PRODUCT: ${f.name}`,
    f.category ? `CATEGORY: ${f.category}` : "",
    f.language ? `PRIMARY LANGUAGE: ${f.language}` : "",
    f.description ? `DESCRIPTION: ${f.description}` : "",
    f.positioning ? `THEIR OWN POSITIONING: ${f.positioning}` : "",
    f.headline ? `READ HEADLINE: ${f.headline}` : "",
    f.insight ? `WHAT THE MARKET SAYS: ${f.insight}` : "",
    (f.keywords ?? []).length ? `KEYWORDS: ${(f.keywords ?? []).join(", ")}` : "",
    (f.competitors ?? []).length ? `KNOWN COMPETITORS: ${(f.competitors ?? []).join(", ")}` : "",
    customers.length ? `SERVED CUSTOMERS (real, who actually bought - infer the common thread for who else to target): ${customers.map((c) => (c.note ? `${c.name} (${c.note})` : c.name)).join(", ")}` : "",
  ].filter(Boolean).join("\n");
}

// The shared core: run the derivation prompt over a FACTS block, return a profile or null.
async function runProfile(facts: string, knownCompetitors: string[]): Promise<IcpProfile | null> {
  try {
    const res = await route({
      task: "analyze", // free Groq 70B
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: `${fenceUntrusted(facts)}\n\nProduce the ICP profile as JSON.` },
      ],
      responseFormat: "json",
      maxTokens: 700,
    });
    const raw = parseJSON<Record<string, unknown>>(res);
    const profile: IcpProfile = {
      whoFor: clean(raw.whoFor),
      buyer: clean(raw.buyer),
      techStack: cleanArr(raw.techStack, 12),
      useCases: cleanArr(raw.useCases, 6),
      competitors: Array.from(new Set([...knownCompetitors, ...cleanArr(raw.competitors, 8)])).slice(0, 8),
      painPoints: cleanArr(raw.painPoints, 6),
      searchSeeds: cleanArr(raw.searchSeeds, 6),
      updatedAt: new Date().toISOString(),
      v: PROFILE_VERSION,
    };
    // A profile is only useful if it has something to search on.
    if (!profile.searchSeeds.length && !profile.techStack.length) return null;
    return profile;
  } catch (e) {
    console.warn("[companion] deriveIcpProfile failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Stateless ICP-profile derivation from explicit inputs (no SignalMemory). Powers the
 * MCP / engine endpoints: a caller gives the product name + description (+ optional
 * customers / competitors / keywords) and gets the same grounded profile the cockpit
 * derives from a user's read. Cached by the inputs so repeat calls are cheap.
 */
export async function deriveIcpProfileFromInputs(input: {
  productName: string;
  description?: string;
  category?: string;
  positioning?: string;
  keywords?: string[];
  competitors?: string[];   // friendly names (not repos)
  customers?: { name: string; note?: string }[];
}): Promise<IcpProfile | null> {
  const name = (input.productName || "").trim();
  const description = (input.description || "").trim();
  const category = (input.category || "").trim();
  const positioning = (input.positioning || "").trim();
  if (!name || !(category || positioning || description)) return null;
  const competitors = (input.competitors ?? []).map((c) => c.trim()).filter(Boolean);
  const facts = buildFacts({ name, category, description, positioning, keywords: input.keywords, competitors, customers: input.customers });
  const ck = cacheKey("icp-profile-inputs", `v${PROFILE_VERSION}`, name.toLowerCase(), facts.slice(0, 240).toLowerCase());
  return withCache<IcpProfile | null>(ck, TTL.LLM, () => runProfile(facts, competitors)).catch(() => null);
}

// Compact context block for the validator + outbound (what "fit" means for this ICP).
export function formatIcpProfile(p?: IcpProfile | null): string {
  if (!p) return "";
  const parts: string[] = [];
  if (p.whoFor) parts.push(`Ideal customer: ${p.whoFor}`);
  if (p.buyer) parts.push(`Buyer: ${p.buyer}`);
  if (p.techStack.length) parts.push(`Tech stack / ecosystem: ${p.techStack.join(", ")}`);
  if (p.useCases.length) parts.push(`Use cases: ${p.useCases.join("; ")}`);
  if (p.competitors.length) parts.push(`Competitors: ${p.competitors.join(", ")}`);
  if (p.painPoints.length) parts.push(`Pains it removes: ${p.painPoints.join("; ")}`);
  return parts.join("\n");
}
