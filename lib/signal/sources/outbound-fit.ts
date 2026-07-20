// Outbound ICP-fit discovery — the OUTBOUND pillar. Two lenses, both honest:
//   1. CUSTOMER-SECTOR LOOKALIKES (the strongest): "you won PhysicsWallah (edtech),
//      so find other edtech companies with the same problems." Per served customer,
//      derive the sector + search same-sector peers.
//   2. PRODUCT-ICP fits: companies matching the product's tech stack + competitors.
// Candidates come from REAL search snippets (grounded, not generated), every one
// validated with the full ICP context before it can become an account. Works with
// zero customers (the product lens still runs). Free Groq only. No em-dashes.

import { serperSearch } from "@/lib/providers/serper";
import { route, parseJSON } from "@/lib/llm-router";
import { fenceUntrusted } from "@/lib/llm-guard";
import { withCache, cacheKey, TTL } from "@/lib/cache";
import { validateNewCandidates } from "@/lib/companion/validate";
import { formatIcpProfile } from "@/lib/companion/icp-profile";
import { deriveCustomerSectors, type CustomerSector } from "@/lib/companion/customer-lookalikes";
import { companyId } from "@/lib/signal/util";
import type { ICP, IcpProfile, IcpRubric, SignalFamily, DiscoveredAccount, Evidence } from "@/lib/signal/types";

const MAX_PRODUCT_SEEDS = 6;
const MAX_RUBRIC_SEEDS = 3;
const MAX_LOOKALIKE_CUSTOMERS = 4;

export interface OutboundFitResult {
  accounts: DiscoveredAccount[];
  sourceLabel: string;
  sourceId: string;
  lookalikeIds: Record<string, string>; // companyId -> "Customer (sector)" for ALL lookalike names (cross-ref)
}
const empty = (lookalikeIds: Record<string, string> = {}): OutboundFitResult => ({ accounts: [], sourceLabel: "Outbound ICP fit", sourceId: "outbound-fit", lookalikeIds });

interface Cand { name: string; reason: string; lookalike: boolean; customer?: string }

// Seeds derived from the weighted RUBRIC: hunt companies that would SCORE on the
// dimensions that actually predict a deal (the technical precondition, the regulated
// vertical, the M&A / single-view signal), by turning each dimension's `detect` clue
// into a search phrase. Deterministic; validate + requireFit filter any noise.
function rubricSeeds(rubric?: IcpRubric | null): string[] {
  if (!rubric?.dimensions?.length) return [];
  const FILLER = /\b(a|an|the|job|jobs|post|posts|posting|naming|named|stated|mention|mentions|mentioned|in|on|their|its|or|and|of|for|with|website|websites|compliance|page|pages|investor|call|calls|news|product|company|from|e\.?g\.?|such|as|to|resolve|need|needs|requirement|initiative|history|multiple|similar|modern|not|just|only|any)\b/gi;
  const seeds: string[] = [];
  for (const d of rubric.dimensions) {
    const cleaned = (d.detect || "")
      .replace(/\([^)]*\)/g, " ")           // drop parentheticals
      .replace(/[^a-zA-Z0-9 ]/g, " ")       // punctuation to space
      .replace(FILLER, " ")
      .replace(/\s+/g, " ")
      .trim();
    const phrase = cleaned.split(" ").filter((w) => w.length > 2).slice(0, 5).join(" ");
    if (phrase.length > 3) seeds.push(`companies ${phrase}`);
  }
  return Array.from(new Set(seeds)).slice(0, MAX_RUBRIC_SEEDS);
}

// ── Product-ICP seeds (tech stack + competitors + rubric dimensions) ───────────
function productSeeds(profile?: IcpProfile | null, rubric?: IcpRubric | null): string[] {
  const base: string[] = [];
  if (profile?.searchSeeds?.length) base.push(...profile.searchSeeds);
  for (const comp of (profile?.competitors ?? []).slice(0, 3)) base.push(`companies using ${comp}`, `${comp} alternatives`);
  // Keep room for the rubric seeds so they are never starved by a long profile list.
  const rubricS = rubricSeeds(rubric);
  const profileS = Array.from(new Set(base.map((s) => s.trim()).filter((s) => s.length > 3))).slice(0, MAX_PRODUCT_SEEDS - Math.min(rubricS.length, MAX_RUBRIC_SEEDS));
  return Array.from(new Set([...profileS, ...rubricS]));
}

// The rubric rendered as validator context: what a strong fit actually shows.
function rubricContext(rubric?: IcpRubric | null): string {
  if (!rubric?.dimensions?.length) return "";
  const dims = rubric.dimensions.map((d) => `- ${d.label}: ${d.detect}`).join("\n");
  return `WHAT MAKES A STRONG FIT (a real buyer shows one or more of these):\n${dims}`;
}

// Extract adopter/user company names from real snippets (free 70B, grounded).
async function extractNames(text: string, exclude: string[], space: string): Promise<string[]> {
  if (!text.trim()) return [];
  try {
    const res = await route({
      task: "analyze",
      messages: [
        { role: "system", content: `You extract REAL COMPANY NAMES that are USERS, ADOPTERS, or CUSTOMERS mentioned in search-result text about a space. Only names that appear in the text. EXCLUDE the technology vendors/tools/products themselves, the listed competitors, publications/blogs, and generic words. We want the companies that would USE a tool in this space. Return ONLY JSON: {"companies":["Name", ...]} up to 15.` },
        { role: "user", content: `SPACE: ${space || "(not specified)"}\nEXCLUDE VENDORS/TOOLS: ${exclude.join(", ") || "(none)"}\n\nSEARCH RESULTS:\n${fenceUntrusted(text)}\n\nExtract the adopter/user companies named.` },
      ],
      responseFormat: "json",
      maxTokens: 500,
    });
    const raw = parseJSON<{ companies?: unknown }>(res);
    return (Array.isArray(raw.companies) ? raw.companies : []).map((c) => String(c).trim()).filter(Boolean).slice(0, 15);
  } catch { return []; }
}

// Extract lookalikes, each mapped to the served customer it resembles (snippets are
// tagged "[peer of X]" so one call can attribute each company to a customer). Matches on
// SECTOR + SCALE (a true twin), not just the same sector word.
async function extractLookalikes(text: string, refs: { name: string; sector: string; scale: string }[]): Promise<{ name: string; like: string }[]> {
  if (!text.trim() || !refs.length) return [];
  const refList = refs.map((r) => `${r.name}: a ${r.sector || "company"}${r.scale ? ` (${r.scale})` : ""}`).join("\n");
  try {
    const res = await route({
      task: "analyze",
      messages: [
        { role: "system", content: `Each search result is tagged "[peer of X]" where X is one of the REFERENCE CUSTOMERS below. Extract REAL OPERATING COMPANIES that are TRUE TWINS of the tagged customer X: the SAME kind of business AND a SIMILAR SCALE/size (a peer that a vendor selling to X could also sell to). For each, set "name" and "like" = the reference customer X. STRICT: include a company ONLY if it clearly matches BOTH X's sector AND X's scale. EXCLUDE the reference customers themselves, data vendors / tools / software products, consultancies, publications, listicle sites, global giants far bigger than X, and tiny unknowns. Return ONLY JSON: {"companies":[{"name":"...","like":"..."}]} up to 20.` },
        { role: "user", content: `REFERENCE CUSTOMERS:\n${refList}\n\nSEARCH RESULTS:\n${fenceUntrusted(text)}\n\nExtract the true-twin companies and which customer each resembles.` },
      ],
      responseFormat: "json",
      maxTokens: 700,
    });
    const raw = parseJSON<{ companies?: unknown }>(res);
    return (Array.isArray(raw.companies) ? raw.companies : [])
      .map((c) => ({ name: String((c as Record<string, unknown>)?.name ?? "").trim(), like: String((c as Record<string, unknown>)?.like ?? "").trim() }))
      .filter((c) => c.name)
      .slice(0, 20);
  } catch { return []; }
}

async function gatherLookalikes(sectors: CustomerSector[]): Promise<Cand[]> {
  const key = process.env.SERPER_API_KEY;
  const top = sectors.filter((s) => s.seeds.length).slice(0, MAX_LOOKALIKE_CUSTOMERS);
  if (!key || !top.length) return [];
  // Cache the serper sweep + the extract, mirroring gatherIcpFits. Keyed on the sector
  // names + seeds so it's stable per customer set. The throw-on-empty inside means a
  // transient serper/LLM failure is NOT cached (caching empty would suppress lookalikes
  // for the TTL - the exact thin-outbound symptom we're fixing).
  const ck = cacheKey("outbound-lookalikes", "v2", top.map((s) => `${s.name}~${s.sector}~${s.scale}~${s.seeds.join(",")}`).join("|").toLowerCase());
  return withCache<Cand[]>(ck, TTL.SERPER, async () => {
    const tagged: string[] = [];
    await Promise.allSettled(
      top.flatMap((s) => s.seeds.map(async (q) => {
        const res = await serperSearch(q, key, { num: 5 }).catch(() => null);
        for (const o of res?.organic ?? []) tagged.push(`[peer of ${s.name}] ${o.title} ${o.snippet}`);
      })),
    );
    if (!tagged.length) throw new Error("no lookalike snippets");
    const pairs = await extractLookalikes(tagged.join("\n").slice(0, 9000), top.map((s) => ({ name: s.name, sector: s.sector, scale: s.scale })));
    const byName = new Map(top.map((s) => [s.name.toLowerCase(), s]));
    const cands: Cand[] = pairs.map((p) => {
      const s = byName.get(p.like.toLowerCase());
      const cust = s?.name ?? p.like;
      return { name: p.name, lookalike: true, customer: cust, reason: s?.sector ? `Like ${cust}, your ${s.sector} customer` : `Like ${cust}, your customer` };
    });
    if (!cands.length) throw new Error("no lookalikes extracted");
    return cands;
  }).catch(() => [] as Cand[]);
}

async function gatherIcpFits(profile: IcpProfile | null | undefined, icp: ICP, rubric?: IcpRubric | null): Promise<Cand[]> {
  const seeds = productSeeds(profile, rubric);
  if (!seeds.length || !process.env.SERPER_API_KEY) return [];
  const space = profile?.whoFor || icp.description || "";
  const names = await withCache<string[]>(
    cacheKey("outbound-icp", "v2", (icp.description || "").toLowerCase(), seeds.join("|").toLowerCase()),
    TTL.SERPER,
    async () => {
      const key = process.env.SERPER_API_KEY!;
      const snippets: string[] = [];
      await Promise.allSettled(seeds.map(async (q) => {
        const res = await serperSearch(q, key, { num: 6 }).catch(() => null);
        for (const o of res?.organic ?? []) snippets.push(`${o.title} ${o.snippet}`);
      }));
      if (!snippets.length) return [];
      return extractNames(snippets.join("\n").slice(0, 8000), [...(profile?.competitors ?? []), profile?.whoFor ?? ""].filter(Boolean), space);
    },
  ).catch(() => [] as string[]);
  return names.map((n) => ({ name: n, lookalike: false, reason: profile?.whoFor ? `Fits your ICP: ${profile.whoFor}` : "Fits your ICP" }));
}

/**
 * Discover validated outbound accounts: customer-sector lookalikes (strongest) +
 * product-ICP fits. Returns the new accounts PLUS lookalikeIds (every lookalike
 * companyId -> "Customer (sector)") so the scan can tag existing signal accounts that
 * are also sector lookalikes (the "lookalike + signal" mode). Empty without a serper key.
 */
export async function discoverOutboundFit(
  icp: ICP,
  opts: { profile?: IcpProfile | null; rubric?: IcpRubric | null; customers?: { name: string; note?: string }[]; existingIds?: Set<string> } = {},
): Promise<OutboundFitResult> {
  if (!process.env.SERPER_API_KEY) return empty();
  const profile = opts.profile ?? null;
  const rubric = opts.rubric ?? null;
  const customers = (opts.customers ?? []).filter((c) => c.name?.trim());
  const product = profile?.whoFor || icp.description || "";

  const sectors = customers.length ? await deriveCustomerSectors(customers, product).catch(() => [] as CustomerSector[]) : [];
  const [lookalikes, icpFits] = await Promise.all([gatherLookalikes(sectors), gatherIcpFits(profile, icp, rubric)]);

  // lookalikeIds: EVERY lookalike companyId -> "Customer (sector)" (incl. ones we already track).
  const sectorByCust = new Map(sectors.map((s) => [s.name.toLowerCase(), s]));
  const lookalikeIds: Record<string, string> = {};
  for (const c of lookalikes) {
    if (!c.customer) continue;
    const s = sectorByCust.get(c.customer.toLowerCase());
    lookalikeIds[companyId(c.name)] = s?.sector ? `${c.customer} (${s.sector})` : c.customer;
  }

  // Pool + dedupe (prefer the lookalike tag), drop ones we already track (additive).
  const byId = new Map<string, Cand>();
  for (const c of [...lookalikes, ...icpFits]) {
    if (!c.name) continue;
    const id = companyId(c.name);
    const ex = byId.get(id);
    if (!ex || (c.lookalike && !ex.lookalike)) byId.set(id, c);
  }
  const existing = opts.existingIds ?? new Set<string>();
  const fresh = [...byId.values()].filter((c) => !existing.has(companyId(c.name)));
  if (!fresh.length) return empty(lookalikeIds);

  // Validate ALL with the full ICP context. A lookalike's context says "Like {customer},
  // your {sector} customer" - the validator must VERIFY the candidate is genuinely in
  // that sector (so Uber is rejected for "fintech lending", a data vendor for "consumer
  // internet"), AND a company in a proven customer sector counts as a fit even if it is
  // not in the product's own category (the customers are fintech/edtech/consumer, not
  // "data-infra"). Both guards, so we get real sector peers and no noise.
  const sectorList = Array.from(new Set(sectors.map((s) => s.sector).filter(Boolean)));
  const profileContext = [
    formatIcpProfile(profile),
    rubricContext(rubric),
    sectorList.length ? `PROVEN CUSTOMER SECTORS: ${sectorList.join(", ")}. A real company GENUINELY in one of these sectors is a fit even if it is not in the product's own category.` : "",
    `Many candidates carry a context "Like {customer}, a {sector} company". Mark such a candidate valid ONLY if it is genuinely a real OPERATING company in that SAME sector; reject it if it is a different kind of business, a data vendor / tool, or an unrelated giant company.`,
  ].filter(Boolean).join("\n");
  const valid = await validateNewCandidates(
    fresh.map((c) => ({ name: c.name, note: c.reason })),
    { userTool: product, icp: product, requireFit: true, profile: profileContext },
  );
  const validIds = new Set(valid.map((v) => companyId(v.name)));
  const fitReason = new Map(valid.map((v) => [companyId(v.name), v.fit]));
  if (!validIds.size) return empty(lookalikeIds);

  const at = new Date().toISOString();
  const accounts: DiscoveredAccount[] = fresh.filter((c) => validIds.has(companyId(c.name))).map((c) => {
    const id = companyId(c.name);
    const reason = c.lookalike ? c.reason : (fitReason.get(id) || c.reason);
    const ev: Evidence = { source: "outbound-fit", kind: "fit", label: c.lookalike ? "Lookalike" : "ICP fit", detail: reason, postingId: `fit:${id}`, matchedKeywords: [], at };
    return {
      id, name: c.name, role: reason, remote: false, url: undefined,
      source: "outbound-fit", tier: "new" as const, evidence: [ev], postingId: ev.postingId,
      summary: c.lookalike ? `Outbound. ${reason}.` : `Outbound fit. ${reason}.`,
      text: `${c.name} ${reason}`,
      signals: c.lookalike ? ["fit", "lookalike"] : ["fit"],
      families: ["fit" as SignalFamily], matchedKeywords: [],
      lookalikeOf: c.lookalike ? lookalikeIds[id] : undefined,
    };
  });

  return { accounts, lookalikeIds, sourceLabel: "Outbound ICP fit + customer lookalikes", sourceId: "outbound-fit" };
}
