// Mine the user's OWN website — the goldmine sitting in plain sight. Extracts the
// companies they have already won (testimonials / logos / case studies, the seed for
// outbound lookalikes), their positioning copy (especially vs-competitor framing),
// and named competitors. Deterministic fetch + ONE LLM extract, then every extracted
// COMPANY is run through the validator (lib/companion/validate) so a hallucinated or
// academic "customer" is never stored. Real-or-absent. No em-dashes.

import "server-only";
import { readUrl } from "@/lib/providers/jina";
import { serperSearch } from "@/lib/providers/serper";
import { route, parseJSON, GTM_PERSONA } from "@/lib/llm-router";
import { UNTRUSTED_GUARD, fenceUntrusted } from "@/lib/llm-guard";
import { validateNewCandidates } from "@/lib/companion/validate";
import { companyId } from "@/lib/signal/util";

export interface SiteCustomer { name: string; note?: string }
export interface SiteCompetitor { name: string; repo?: string }
export interface SiteIntel { customers: SiteCustomer[]; positioning: string; competitors: SiteCompetitor[] }

const EMPTY: SiteIntel = { customers: [], positioning: "", competitors: [] };

// Customer/case-study pages live on a subpage that the homepage markdown does not
// always surface (Jina can drop the nav). So we discover the page three ways: the
// homepage link, common paths, and a search. Crawl the ones that resolve.
const CUSTOMER_PATHS = ["/customers", "/customer-stories", "/customer-success", "/case-studies", "/case-study", "/success-stories", "/testimonials", "/stories"];
const CUSTOMER_URL_RE = /customer|case-?stud|success-?stor|testimonial/i;

async function gatherCustomerText(website: string, homepageMarkdown: string, displayName: string, jinaKey?: string): Promise<string> {
  let origin = website.replace(/\/+$/, "");
  try { origin = new URL(website).origin; } catch { /* keep */ }

  const candidates = new Set<string>();
  const fromHome = findSubpageUrl(homepageMarkdown, website);
  if (fromHome) candidates.add(fromHome);
  for (const p of CUSTOMER_PATHS) candidates.add(origin + p);

  const serperKey = process.env.SERPER_API_KEY;
  if (serperKey) {
    try {
      const res = await serperSearch(`"${displayName}" (customers OR "case studies" OR "customer stories")`, serperKey, { num: 5 });
      for (const o of res.organic ?? []) {
        if (o.link && (o.link.startsWith(origin) || CUSTOMER_URL_RE.test(o.link))) candidates.add(o.link);
      }
    } catch { /* best-effort */ }
  }

  // Crawl the candidates in parallel, keep the ones with real content (cap 3 pages).
  const settled = await Promise.allSettled(
    Array.from(candidates).slice(0, 8).map(async (u) => {
      const r = await readUrl(u, jinaKey).catch(() => null);
      return r?.content && r.content.length > 250 ? `[${u}]\n${r.content.slice(0, 4000)}` : null;
    }),
  );
  return settled.flatMap((s) => (s.status === "fulfilled" && s.value ? [s.value] : [])).slice(0, 3).join("\n\n");
}

// Find the first customers / case-study / compare subpage linked from the homepage,
// so testimonials that live on a /customers page are not missed. Best-effort.
function findSubpageUrl(markdown: string, website: string): string | null {
  const urlRe = /(https?:\/\/[^\s)"'<>]+|\/[a-z0-9/_-]+)/gi;
  const kw = /(customers?|case-?stud|testimonial|success-?stor|compare|\/vs\/|alternatives?)/i;
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = urlRe.exec(markdown)) !== null) {
    let u = m[1];
    if (!kw.test(u)) continue;
    if (u.startsWith("/")) { try { u = new URL(u, website).href; } catch { continue; } }
    if (!/^https?:/i.test(u)) continue;
    if (seen.has(u)) continue;
    seen.add(u);
    return u;
  }
  return null;
}

const EXTRACT_SYSTEM = `${GTM_PERSONA}

${UNTRUSTED_GUARD}

You read a company's OWN website content and extract three things, using ONLY what is present. Never invent.
1. customers: companies shown as CUSTOMERS (testimonials, "trusted by", customer logos, case studies). For EACH, set "name" (the company, not a person, not the vendor itself, not a generic word) and "note" = their industry/sector + what they used the product for, when the page says it (e.g. "edtech, MongoDB CDC into a lakehouse"). Leave note empty if the page does not say.
2. positioning: 1 to 3 sentences on how THEY position themselves, especially against competitors (what they say makes them different). Use their framing, do not editorialise.
3. competitors: companies they name as competitors or in comparisons ("vs X", "alternative to X", "unlike X"). Names only.
If a section is not present in the content, return an empty array or empty string. Do not guess.
Return ONLY JSON: {"customers":[{"name":"...","note":"..."}],"positioning":"...","competitors":[{"name":"...","repo":"owner/name or empty"}]}.`;

const clean = (s: string) => s.trim().replace(/\s*[—–]\s*/g, ", ");

/**
 * Extract validated customers + positioning + competitors from the user's website.
 * `websiteText` is the homepage markdown (already fetched by the read pipeline). On any
 * failure returns empty (the caller stores nothing). Costs: at most one extra page
 * fetch + one extract LLM call + one validation LLM call.
 */
export async function extractSiteIntel(opts: {
  website: string;
  displayName: string;
  websiteText: string;
  jinaKey?: string;
  userTool: string;
  icp: string;
}): Promise<SiteIntel> {
  const base = (opts.websiteText || "").trim();
  if (!base) return EMPTY;

  // Homepage (positioning/competitors) + the customers/case-study pages (the customers
  // often live only there, not on the homepage), discovered + crawled robustly.
  let text = base.slice(0, 5000);
  try {
    const customerText = await gatherCustomerText(opts.website, base, opts.displayName, opts.jinaKey);
    if (customerText) text += `\n\n=== CUSTOMER / CASE-STUDY PAGES ===\n${customerText}`;
  } catch { /* best-effort */ }

  let raw: { customers?: unknown; positioning?: unknown; competitors?: unknown };
  try {
    const res = await route({
      task: "analyze", // 70B (free) — accuracy on customer/competitor extraction matters
      messages: [
        { role: "system", content: EXTRACT_SYSTEM },
        { role: "user", content: `COMPANY: ${opts.displayName}\n\nWEBSITE CONTENT:\n${fenceUntrusted(text)}\n\nExtract customers, positioning, competitors as JSON.` },
      ],
      responseFormat: "json",
      maxTokens: 800,
    });
    raw = parseJSON(res);
  } catch (e) {
    console.warn("[read] extractSiteIntel failed:", e instanceof Error ? e.message : e);
    return EMPTY;
  }

  const asName = (c: unknown): string => (typeof c === "string" ? c : typeof (c as Record<string, unknown>)?.name === "string" ? String((c as Record<string, unknown>).name) : "").trim();
  const rawCustomers = (Array.isArray(raw.customers) ? raw.customers : []).map((c) => ({ name: asName(c), note: typeof (c as Record<string, unknown>)?.note === "string" ? clean(String((c as Record<string, unknown>).note)) : undefined })).filter((c) => c.name);
  const rawCompetitors = (Array.isArray(raw.competitors) ? raw.competitors : []).map((c) => ({ name: asName(c), repo: typeof (c as Record<string, unknown>)?.repo === "string" && (c as Record<string, unknown>).repo ? String((c as Record<string, unknown>).repo).trim() : undefined })).filter((c) => c.name);
  const positioning = typeof raw.positioning === "string" ? clean(raw.positioning).slice(0, 800) : "";

  // Validate every extracted company in ONE pass (customers are already-won so requireFit
  // is off; we just need "is it a real company, not academic / a person / junk").
  const validIds = new Set<string>();
  if (rawCustomers.length || rawCompetitors.length) {
    const valid = await validateNewCandidates(
      [...rawCustomers, ...rawCompetitors].map((c) => ({ name: c.name })),
      { userTool: opts.userTool, icp: opts.icp, requireFit: false },
    );
    for (const v of valid) validIds.add(companyId(v.name));
  }

  return {
    customers: rawCustomers.filter((c) => validIds.has(companyId(c.name))).slice(0, 12),
    positioning,
    competitors: rawCompetitors.filter((c) => validIds.has(companyId(c.name))).slice(0, 8),
  };
}
