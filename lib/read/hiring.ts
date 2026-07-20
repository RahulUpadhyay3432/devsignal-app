// "Stars AND hires" — the dense cross-relation (the wedge, done deep).
//
// We probe the ALREADY-RESOLVED stargazer companies' own public ATS boards
// (Greenhouse, Lever, Ashby). So every hit is, by construction, a company that
// starred the repo AND is hiring an in-category role — the band IS the cross-
// relation, not a lucky intersection. ATS has no "who's hiring data engineers"
// endpoint; you can only probe known company tokens, and stargazers are that set.
//
// Honesty by construction:
//  - Deterministic gate before any AI: token resolution + collision guard +
//    role-keyword title match are all deterministic. The ONE AI call only
//    PROPOSES which specific role phrases to look for; it never sees the postings
//    firehose and never invents a posting.
//  - Every row is a real, currently-open, dated posting with a working link.
//  - "Checked Greenhouse/Lever/Ashby, found none" is a valid honest state.

import { fetchWithRetry } from "@/lib/fetch-retry";
import { withCache, cacheKey, TTL } from "@/lib/cache";
import { route, parseJSON } from "@/lib/llm-router";
import { companyId, slug, matchKeywords } from "@/lib/signal/util";
import type { RepoCategory } from "./sources";
import type { ReadCompany, ReadHiring, ReadHiringCompany } from "./types";

const MAX_COMPANIES = 40; // ranked cap (sg.companies is pre-ranked) — yield plateaued past this on olake; balances cold-read latency in the 60s budget

type Ats = "greenhouse" | "lever" | "ashby";
interface Job { title: string; url: string; postedAt: string }
interface BoardResult { companyName: string | null; jobs: Job[] }

// ─── Role-keyword proposal (the recon pattern: AI proposes, deterministic decides) ──

// Over-broad single terms match nearly every company and recreate the usage
// false-positive problem from the other side. Hard-reject them.
const BANNED_ROLES = new Set([
  "engineer", "developer", "software engineer", "swe", "programmer", "coder",
  "backend", "frontend", "back end", "front end", "full stack", "fullstack",
  "manager", "intern", "contractor", "consultant", "architect",
]);

const FALLBACK_ROLES: Record<RepoCategory, string[]> = {
  data:     ["data engineer", "platform engineer", "analytics engineer", "data infrastructure", "data platform"],
  ai:       ["machine learning engineer", "ml engineer", "ai engineer", "ml infrastructure", "research engineer"],
  devops:   ["platform engineer", "site reliability engineer", "infrastructure engineer", "devops engineer"],
  api:      ["platform engineer", "integration engineer", "developer experience", "api developer"],
  cli:      ["platform engineer", "developer experience", "developer advocate", "infrastructure engineer"],
  frontend: ["frontend engineer", "web developer", "design engineer", "ui engineer"],
  unknown:  ["platform engineer", "developer experience", "infrastructure engineer", "developer advocate"],
};

// Deterministic specificity gate: keep only specific multi-word phrases.
function tightenRoles(roles: string[]): string[] {
  const clean = roles
    .map((s) => s.toLowerCase().trim().replace(/[^a-z0-9 +/-]/g, "").trim())
    .filter((s) => s.length >= 5 && s.includes(" ") && !BANNED_ROLES.has(s));
  return [...new Set(clean)].slice(0, 10);
}

export async function proposeRoleKeywords(
  displayName: string,
  category: RepoCategory,
  topics: string[],
  description: string,
): Promise<string[]> {
  let proposed: string[] = [];
  try {
    const res = await route({
      task: "classify",
      messages: [
        {
          role: "system",
          content: `You name the SPECIFIC job titles a company hires for when it ADOPTS a developer tool in this category. Return ONLY specific multi-word role phrases a buyer team actually uses (e.g. "data engineer", "platform engineer", "analytics engineer", "data infrastructure", "developer experience"). NEVER return bare generic words ("engineer", "developer", "software engineer", "backend") — they match every company. Return JSON only: {"roles": ["phrase", ...]} with 6-10 phrases.`,
        },
        {
          role: "user",
          content: `Tool: ${displayName}\nCategory: ${category}\nTopics: ${topics.slice(0, 8).join(", ")}\nDescription: ${(description || "").slice(0, 300)}`,
        },
      ],
      responseFormat: "json",
      maxTokens: 200,
    });
    const parsed = parseJSON<{ roles?: string[] }>(res);
    proposed = Array.isArray(parsed.roles) ? parsed.roles : [];
  } catch {
    proposed = [];
  }
  // The AI over-specifies into niche/invented phrases ("apache iceberg developer",
  // "olake fusion engineer") that never appear on real postings. Drop any phrase
  // that embeds the tool name, then ALWAYS union with the realistic, common titles
  // so the match set contains the phrases real job boards actually use.
  const nameSlug = displayName.toLowerCase();
  const tightened = tightenRoles(proposed).filter((r) => !r.includes(nameSlug));
  const base = FALLBACK_ROLES[category] ?? FALLBACK_ROLES.unknown;
  return [...new Set([...base, ...tightened])].slice(0, 12);
}

// ─── ATS probes (public, no auth, cached — boards are stable within a session) ──

async function getJson(url: string): Promise<unknown | null> {
  try {
    const res = await fetchWithRetry(url, { headers: { "User-Agent": "DevSignal/1.0", Accept: "application/json" } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function probeGreenhouse(token: string): Promise<BoardResult | null> {
  const data = await getJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=false`) as
    { jobs?: { title?: string; absolute_url?: string; updated_at?: string }[] } | null;
  const jobs = (data?.jobs ?? []).filter((j) => j.title && j.absolute_url).map((j) => ({
    title: String(j.title), url: String(j.absolute_url), postedAt: j.updated_at ? String(j.updated_at) : "",
  }));
  if (jobs.length === 0) return null;
  const meta = await getJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}`) as { name?: string } | null;
  return { companyName: meta?.name ? String(meta.name) : null, jobs };
}

async function probeLever(token: string): Promise<BoardResult | null> {
  const data = await getJson(`https://api.lever.co/v0/postings/${encodeURIComponent(token)}?mode=json`) as
    { text?: string; hostedUrl?: string; createdAt?: number }[] | null;
  if (!Array.isArray(data)) return null;
  const jobs = data.filter((p) => p.text && p.hostedUrl).map((p) => ({
    title: String(p.text), url: String(p.hostedUrl), postedAt: typeof p.createdAt === "number" ? new Date(p.createdAt).toISOString() : "",
  }));
  if (jobs.length === 0) return null;
  return { companyName: null, jobs }; // Lever exposes no verified company name
}

async function probeAshby(token: string): Promise<BoardResult | null> {
  const data = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(token)}?includeCompensation=false`) as
    { jobs?: { title?: string; jobUrl?: string; publishedAt?: string }[]; name?: string } | null;
  const jobs = (data?.jobs ?? []).filter((j) => j.title && j.jobUrl).map((j) => ({
    title: String(j.title), url: String(j.jobUrl), postedAt: j.publishedAt ? String(j.publishedAt) : "",
  }));
  if (jobs.length === 0) return null;
  return { companyName: data?.name ? String(data.name) : null, jobs };
}

const PROBES: Record<Ats, (t: string) => Promise<BoardResult | null>> = {
  greenhouse: probeGreenhouse, lever: probeLever, ashby: probeAshby,
};

function probe(ats: Ats, token: string): Promise<BoardResult | null> {
  return withCache(cacheKey("read", "hiring", ats, token), TTL.JINA, () => PROBES[ats](token));
}

// ─── Token resolution + collision guard ────────────────────────────────────────

// Short/common slugs collide ("acme" could be any Acme). Used only to gate the
// name-less ATS (Lever, and Ashby when it omits the org name).
const COMMON_SLUG = new Set([
  "acme", "test", "demo", "app", "api", "data", "cloud", "dev", "labs", "team",
  "hq", "get", "go", "the", "new", "io", "co", "inc", "corp", "tech", "ai", "ml",
]);
function companyIdKey(name: string): string {
  return companyId(name).replace(/^acct_/, "");
}
function distinctive(token: string): boolean {
  return token.length >= 6 && !COMMON_SLUG.has(token);
}
function candidateTokens(name: string): string[] {
  return [...new Set([companyIdKey(name), slug(name)])].filter((t) => t.length >= 2);
}

// Verify a probed board belongs to THIS company, then keep only in-category jobs.
// Name-verified (Greenhouse/Ashby) is headline-eligible. Name-less (Lever, or
// Ashby without a name) is accepted ONLY when the token is distinctive AND equals
// the company's canonical key — never a short/common slug (the "wrong Acme" risk).
// Governance / board / advisory titles are NOT an in-category operational hire (an
// "Independent Board Director" posting is not a buyer adopting the tool). Excluded
// before the keyword match. NOTE: this does NOT touch "Director of Engineering" etc.
export const NON_IC_ROLES = /\b(board\s+(member|director|seat)|board of directors|independent\s+\w*\s*director|non.?executive\s+director|advisory\s+board|\badvisor\b|\bcounsel\b|\btrustee\b)\b/i;
function verifyAndMatch(
  board: BoardResult,
  company: ReadCompany,
  ats: Ats,
  token: string,
  roleKeywords: string[],
): Job | null {
  if (board.companyName) {
    if (companyId(board.companyName) !== companyId(company.name)) return null; // collision
  } else {
    const t = token.toLowerCase(); // tokens may be case-preserving (Ashby); compare case-insensitively
    if (!(distinctive(t) && t === companyIdKey(company.name))) return null;
  }
  const matched = board.jobs.filter((j) => matchKeywords(j.title, roleKeywords).length > 0 && !NON_IC_ROLES.test(j.title));
  if (matched.length === 0) return null;
  // Most recent in-category posting represents the company.
  return matched.sort((a, b) => (Date.parse(b.postedAt) || 0) - (Date.parse(a.postedAt) || 0))[0];
}

async function resolveCompanyHiring(company: ReadCompany, roleKeywords: string[]): Promise<ReadHiringCompany | null> {
  const tokens = candidateTokens(company.name);
  // Name-verified ATS try both candidates; name-less Lever only the canonical key.
  const attempts: { ats: Ats; token: string }[] = [];
  for (const t of tokens) { attempts.push({ ats: "greenhouse", token: t }, { ats: "ashby", token: t }); }
  // Ashby tokens are case-sensitive and usually the company's PascalCase name.
  const cased = company.name.replace(/[^a-zA-Z0-9]/g, "");
  if (cased && cased.toLowerCase() !== cased) attempts.push({ ats: "ashby", token: cased });
  attempts.push({ ats: "lever", token: companyIdKey(company.name) });

  const results = await Promise.allSettled(attempts.map(async (a) => {
    const board = await probe(a.ats, a.token);
    if (!board) return null;
    const job = verifyAndMatch(board, company, a.ats, a.token, roleKeywords);
    return job ? { ats: a.ats, job } : null;
  }));

  const hits = results.flatMap((r) => (r.status === "fulfilled" && r.value ? [r.value] : []));
  if (hits.length === 0) return null;
  // Prefer the most recent posting across the ATS that verified.
  const best = hits.sort((a, b) => (Date.parse(b.job.postedAt) || 0) - (Date.parse(a.job.postedAt) || 0))[0];
  return {
    name: company.name,
    role: best.job.title,
    url: best.job.url,
    postedAt: best.job.postedAt,
    ats: best.ats,
    stargazerCount: company.count,
  };
}

// ─── Survivor role-confirm pass (AI judges real survivors, never the firehose) ──
// Runs AFTER the deterministic keyword-match gate. The LLM sees only the 1-5
// surviving postings and judges whether each role is genuinely a buyer of this
// tool's category (yes/no + one-line reason). It never invents — it only removes.
// Failure fallback: keep keyword survivors intact (degrade to current behaviour).

async function confirmRolesInCategory(
  companies: ReadHiringCompany[],
  displayName: string,
  category: RepoCategory,
  description: string,
): Promise<ReadHiringCompany[]> {
  if (companies.length === 0) return companies;
  try {
    const numbered = companies.map((c, i) => `${i}: company="${c.name}" role="${c.role}"`).join("\n");
    const res = await route({
      task: "reason",
      messages: [
        {
          role: "system",
          content: `You judge whether a job posting belongs to the buyer persona for a specific developer tool category. A role is in-category if the team that hires for it would EVALUATE, ADOPT, or OPERATE a tool in this category as part of their work. Strict: a generic role (embedded systems, client platform, frontend, mobile) that does not interact with this category is inCategory:false. Also reject board, advisory, independent-director, or other non-IC governance titles: buyers are operators / individual contributors, not board members. Return ONLY JSON: {"results":[{"i":0,"inCategory":true,"reason":"<=12 words"},...]}.`,
        },
        {
          role: "user",
          content: `Tool: ${displayName}\nCategory: ${category}\nDescription: ${(description || "").slice(0, 300)}\n\nSurviving postings (keyword-matched):\n${numbered}\n\nFor each posting, return inCategory (boolean) and a reason (<=12 words).`,
        },
      ],
      responseFormat: "json",
      maxTokens: 300,
    });
    const parsed = parseJSON<{ results?: { i: number; inCategory: boolean; reason: string }[] }>(res);
    // No results array at all — unparseable, keep keyword survivors.
    if (!Array.isArray(parsed.results) || parsed.results.length === 0) return companies;
    const kept: ReadHiringCompany[] = [];
    for (const verdict of parsed.results) {
      if (typeof verdict.i !== "number" || !companies[verdict.i]) continue;
      if (verdict.inCategory) {
        kept.push({ ...companies[verdict.i], whyInCategory: verdict.reason ?? undefined });
      }
    }
    // Trust the verdict — "all off-category" is a valid honest result, not a fallback.
    return kept;
  } catch {
    return companies; // LLM error — degrade to keyword survivors
  }
}

export async function resolveHiring(
  stargazers: ReadCompany[],
  displayName: string,
  category: RepoCategory,
  topics: string[],
  description: string,
  roles?: string[],          // intake persona roles — when set, drive the search instead of the LLM proposal
): Promise<ReadHiring> {
  const empty: ReadHiring = { available: false, sampled: 0, resolved: 0, companies: [], roleKeywords: [] };
  if (stargazers.length === 0) return empty;

  // When the user named their target roles in the intake, search those (tightened
  // + unioned with the category fallbacks so real posting titles stay covered).
  // Otherwise the AI proposes the role phrases. Either way the gate is deterministic.
  const roleKeywords = roles?.length
    ? Array.from(new Set([...tightenRoles(roles), ...(FALLBACK_ROLES[category] ?? FALLBACK_ROLES.unknown)])).slice(0, 12)
    : await proposeRoleKeywords(displayName, category, topics, description);
  if (roleKeywords.length === 0) return empty;

  const targets = stargazers.slice(0, MAX_COMPANIES); // pre-ranked: top companies first
  const resolved = await Promise.allSettled(targets.map((c) => resolveCompanyHiring(c, roleKeywords)));

  const agg = new Map<string, ReadHiringCompany>();
  for (const r of resolved) {
    const c = r.status === "fulfilled" ? r.value : null;
    if (!c) continue;
    const id = companyId(c.name);
    if (!agg.has(id)) agg.set(id, c);
  }

  const keywordSurvivors = [...agg.values()].sort(
    (a, b) => (b.stargazerCount ?? 0) - (a.stargazerCount ?? 0) || (Date.parse(b.postedAt) || 0) - (Date.parse(a.postedAt) || 0),
  );

  // Confirm pass: AI judges whether each survivor's role is genuinely in-category.
  const companies = await confirmRolesInCategory(keywordSurvivors, displayName, category, description);

  return { available: true, sampled: targets.length, resolved: companies.length, companies, roleKeywords };
}
