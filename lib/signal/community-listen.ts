// Community + competitor LISTENING — the conversations happening in your SPACE and
// where a COMPETITOR comes up, not just the threads that name you. This closes the
// brand-only gap in lib/read/mentions.ts: a Reddit thread asking "is {competitor}
// any good, or are there alternatives?" is a live buying conversation we used to miss.
//
// Deterministic (NO LLM), cached, real-or-absent. Only real public threads from
// discussion hosts (Reddit / HN / Lobsters / dev.to), relevance-gated (a competitor
// is named, or an ICP keyword is in the title), deduped, capped. Each thread is a
// pointer to a public discussion (real title + source + link) so it is one click to
// go read or reply. No fabrication and no paraphrase needed (it is a link, not a
// reproduced quote). Degrades to empty without a SERPER_API_KEY (HN stays, it is
// free). No em-dashes.

import { serperSearch, type SerperResult } from "@/lib/providers/serper";
import { fetchHackerNewsData } from "@/lib/hackernews";
import { withCache, cacheKey, TTL } from "@/lib/cache";

export type ThreadKind = "competitor" | "comparison" | "category" | "problem";

export interface CommunityThread {
  kind: ThreadKind;
  title: string;        // the real public thread title
  source: string;       // "Reddit" | "Hacker News" | "Lobsters" | "dev.to" | "Twitter" | "Search"
  url: string;          // the discussion page (where you go to read or reply)
  at: string | null;    // ISO date when the source gives one, else null
  competitor?: string;  // the competitor named (competitor + comparison kinds)
}

export interface CommunityListenResult {
  competitorThreads: CommunityThread[]; // competitor + comparison, the highest-signal set
  categoryThreads: CommunityThread[];   // space chatter matching your ICP keywords
  problemThreads: CommunityThread[];    // brand-agnostic discussions of the PROBLEM you solve
}

export interface ListenInput {
  displayName: string;     // your product name (for the co-mention query)
  keywords: string[];      // ICP keywords (the space) — top few used
  competitors: string[];   // friendly competitor names ("Debezium")
  category?: string;       // the read's synthesised category ("Change-data-capture") — best category anchor
  problemPhrases?: string[]; // the PROBLEM you solve + the SOLUTION space (icpProfile painPoints + useCases), so we find discussions about the problem even when your brand or a competitor is never named
}

const DISCUSSION_HOSTS = ["reddit.com", "news.ycombinator.com", "lobste.rs", "dev.to", "stackoverflow.com", "x.com", "twitter.com"];
const HN_RECENT_DAYS = 365;     // HN stories carry a date; keep the fresh-ish ones
const PER_SECTION = 8;          // cap per surfaced section
const MAX_COMPETITORS = 4;
const MAX_KEYWORDS = 4;

// Generic single words that pull noise on their own ("data" matched a data-center
// cooling thread). Category matching keeps only multi-word phrases or distinctive
// single tokens, never these, so the space gate stays tight (the honesty bar).
const GENERIC_KW = new Set([
  "data", "change", "capture", "code", "open", "source", "tool", "tools", "cloud", "api", "app", "apps",
  "web", "platform", "engine", "system", "service", "server", "client", "framework", "library", "database", "db",
  "go", "rust", "java", "python", "ruby", "node", "js", "typescript", "php", "scala", "kotlin", "swift", "sql",
  "the", "and", "for", "with", "your", "build", "fast", "modern", "simple", "easy", "stack", "infra",
]);

// Normalise + keep only distinctive category keywords. Splits compound inputs on
// separators first ("Change-data-capture / streaming ETL" -> "change data capture",
// "streaming etl"), then keeps a multi-word phrase or a distinctive single token
// (>=5 chars, not generic). The split matters: a category one-liner is often two
// phrases joined by "/" and the whole string never matches a real thread title.
export function refineKeywords(keywords: string[]): string[] {
  const out: string[] = [];
  for (const raw of keywords) {
    for (const seg of raw.split(/[/,;&+|]|\band\b/i)) {
      const norm = seg.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
      if (!norm) continue;
      const isPhrase = norm.includes(" ");
      const isDistinct = norm.length >= 5 && !GENERIC_KW.has(norm);
      if (isPhrase || isDistinct) out.push(norm);
    }
  }
  return Array.from(new Set(out)).slice(0, MAX_KEYWORDS);
}

// Problem phrases run WITHOUT a brand or competitor anchor, so they must be more
// specific than category keywords or they pull cross-domain noise (a generic phrase
// like "high cost" matches "high cost of living"; "real time" matches strategy games).
// Keep only a phrase that is 3+ words, or a 2-word phrase with a distinctive long token
// (>=7 chars). A lone token is dropped (too broad on its own). Honesty over recall.
function refineProblemPhrases(phrases: string[]): string[] {
  return refineKeywords(phrases).filter((p) => {
    const words = p.split(/\s+/).filter(Boolean);
    if (words.length < 2) return false;
    if (words.length >= 3) return true;
    return words.some((w) => w.length >= 7);
  });
}

// owner/name -> a friendly competitor name ("debezium/debezium" -> "Debezium").
export function competitorRepoToName(repo: string): string {
  const tail = repo.split("/").filter(Boolean).pop() ?? repo;
  return tail.split(/[-_.]/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ") || tail;
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

function isDiscussionHost(url: string): boolean {
  const h = hostOf(url);
  return DISCUSSION_HOSTS.some((d) => h === d || h.endsWith(`.${d}`) || h === d.replace(/^www\./, ""));
}

function sourceFromUrl(url: string): string {
  const h = hostOf(url);
  if (h.includes("reddit.com")) return "Reddit";
  if (h.includes("news.ycombinator.com")) return "Hacker News";
  if (h.includes("lobste.rs")) return "Lobsters";
  if (h.includes("dev.to")) return "dev.to";
  if (h.includes("stackoverflow.com")) return "Stack Overflow";
  if (h.includes("x.com") || h.includes("twitter.com")) return "Twitter";
  return "Search";
}

export function normaliseUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/$/, "")}`.toLowerCase();
  } catch { return url.toLowerCase(); }
}

// Best-effort ISO date from a Serper `date` string ("Jan 5, 2024", "2 days ago" ->
// unparseable -> null). Real-or-absent: we never invent a date.
function parseSerperDate(d: string | null): string | null {
  if (!d) return null;
  const t = Date.parse(d);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

async function serperOrganic(query: string, key: string): Promise<SerperResult[]> {
  try {
    const res = await serperSearch(query, key, { num: 8 });
    return res.organic ?? [];
  } catch { return []; }
}

// Map a Serper organic result to a thread IF it passes the relevance gate.
function threadFromSerper(
  r: SerperResult,
  kind: ThreadKind,
  opts: { competitor?: string; mustContain?: string[] },
): CommunityThread | null {
  const url = r.link;
  if (!url || !isDiscussionHost(url)) return null; // conversations only, not vendor SEO pages
  const hay = `${r.title} ${r.snippet}`.toLowerCase();
  if (opts.competitor && !hay.includes(opts.competitor.toLowerCase())) return null;
  if (opts.mustContain && !opts.mustContain.some((k) => r.title.toLowerCase().includes(k.toLowerCase()))) return null;
  return {
    kind,
    title: (r.title || r.snippet || "").trim(),
    source: sourceFromUrl(url),
    url,
    at: parseSerperDate(r.date),
    competitor: opts.competitor,
  };
}

// HN stories for a query (free, no key). Keeps fresh-ish stories whose title passes
// the gate (names the competitor, or contains a keyword for the category set).
async function hnThreads(
  query: string,
  extraKeywords: string[],
  kind: ThreadKind,
  opts: { competitor?: string; mustContain?: string[] },
): Promise<CommunityThread[]> {
  try {
    const data = await fetchHackerNewsData(query, extraKeywords);
    const cutoff = Date.now() - HN_RECENT_DAYS * 86_400_000;
    return data.stories
      .filter((s) => s.title)
      .filter((s) => {
        const t = Date.parse(s.createdAt);
        return Number.isNaN(t) ? true : t >= cutoff;
      })
      .filter((s) => {
        const title = s.title.toLowerCase();
        if (opts.competitor && !title.includes(opts.competitor.toLowerCase())) return false;
        if (opts.mustContain && !opts.mustContain.some((k) => title.includes(k.toLowerCase()))) return false;
        return true;
      })
      .sort((a, b) => b.points - a.points)
      .slice(0, 6)
      .map((s) => ({
        kind,
        title: s.title.trim(),
        source: "Hacker News",
        url: s.storyUrl, // the HN discussion page — where you reply
        at: s.createdAt || null,
        competitor: opts.competitor,
      }));
  } catch { return []; }
}

function dedupeAndCap(threads: CommunityThread[], seen: Set<string>, cap: number): CommunityThread[] {
  const out: CommunityThread[] = [];
  for (const t of threads) {
    if (!t.title) continue;
    const k = normaliseUrl(t.url);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  // Dated newest-first, undated after.
  out.sort((a, b) => (b.at ? Date.parse(b.at) || 0 : 0) - (a.at ? Date.parse(a.at) || 0 : 0));
  return out.slice(0, cap);
}

async function gatherUncached(input: ListenInput): Promise<CommunityListenResult> {
  const key = process.env.SERPER_API_KEY || "";
  const displayName = input.displayName.trim();
  const competitors = Array.from(new Set(input.competitors.map((c) => c.trim()).filter(Boolean))).slice(0, MAX_COMPETITORS);
  const keywords = refineKeywords(input.keywords);

  // Twitter/X is search-only + honest (we never scrape the platform, ToS-barred + its
  // public JSON is blocked from serverless). A Serper `site:x.com OR site:twitter.com`
  // query surfaces real public posts as pointers, exactly like the Reddit site: search.
  const TW = "(site:x.com OR site:twitter.com)";

  // ── Competitor + comparison threads (highest signal) ───────────────────────
  const competitorTasks: Promise<CommunityThread[]>[] = [];
  for (const comp of competitors) {
    // HN (free): stories that name the competitor.
    competitorTasks.push(hnThreads(comp, [], "competitor", { competitor: comp }));
    if (key) {
      // Reddit: people evaluating the competitor or asking for alternatives.
      competitorTasks.push(
        serperOrganic(`site:reddit.com "${comp}" (alternative OR vs OR review OR migrate OR "switch from")`, key)
          .then((rs) => rs.map((r) => threadFromSerper(r, "competitor", { competitor: comp })).filter((t): t is CommunityThread => !!t))
      );
      // Twitter/X: public posts discussing the competitor (search-based, honest).
      competitorTasks.push(
        serperOrganic(`${TW} "${comp}" (alternative OR vs OR "switching from" OR "instead of")`, key)
          .then((rs) => rs.map((r) => threadFromSerper(r, "competitor", { competitor: comp })).filter((t): t is CommunityThread => !!t))
      );
      // Comparison: where you and the competitor come up together.
      if (displayName) {
        competitorTasks.push(
          serperOrganic(`"${displayName}" "${comp}" (vs OR alternative OR comparison)`, key)
            .then((rs) => rs.map((r) => threadFromSerper(r, "comparison", { competitor: comp })).filter((t): t is CommunityThread => !!t))
        );
      }
    }
  }

  // ── Category threads (tight) ───────────────────────────────────────────────
  // PHRASES ONLY. A lone distinct token like "streaming" pulls cross-domain noise
  // (video streaming), so the category set needs an unambiguous multi-word anchor:
  // a phrase keyword, or the read's synthesised category ("change data capture").
  // No phrase anchor -> no category threads (honest empty beats noise).
  const catFromCategory = input.category ? refineKeywords([input.category]) : [];
  const categoryKeywords = Array.from(new Set([...keywords, ...catFromCategory].filter((k) => k.includes(" ")))).slice(0, MAX_KEYWORDS);
  const categoryTasks: Promise<CommunityThread[]>[] = [];
  if (categoryKeywords.length) {
    // HN (free): space discussions.
    categoryTasks.push(hnThreads(categoryKeywords[0], categoryKeywords.slice(1, 3), "category", { mustContain: categoryKeywords }));
    if (key) {
      const orq = categoryKeywords.map((k) => `"${k}"`).join(" OR ");
      categoryTasks.push(
        serperOrganic(`site:reddit.com (${orq})`, key)
          .then((rs) => rs.map((r) => threadFromSerper(r, "category", { mustContain: categoryKeywords })).filter((t): t is CommunityThread => !!t))
      );
    }
  }

  // ── Problem / solution threads (a distinct kind) ───────────────────────────
  // Discussions about the PROBLEM you solve and the SOLUTION space, WITHOUT your brand
  // or a competitor being named (e.g. "how do you do change data capture without a heavy
  // Kafka setup?"). Sourced from the ICP profile (painPoints + useCases); when that is
  // thin, we FALL BACK to the category phrases so the problem lens still surfaces
  // something. Same tight gate: PHRASES ONLY + the phrase must be in the title, so a lone
  // ambiguous token never pulls cross-domain noise. Honest empty when there is no phrase.
  // Seed the problem track from the ICP painPoints/useCases AND the category phrases,
  // so it always runs the question-framed queries over anchors that actually appear in
  // real titles (a rich painPoint alone can be too specific to match). Union, deduped.
  const refinedProblems = refineProblemPhrases(input.problemPhrases ?? []);
  const problemSeeds = Array.from(new Set([...refinedProblems, ...categoryKeywords])).slice(0, MAX_KEYWORDS);
  const problemTasks: Promise<CommunityThread[]>[] = [];
  for (const phrase of problemSeeds) {
    // HN (free): people discussing the problem/solution.
    problemTasks.push(hnThreads(phrase, [], "problem", { mustContain: [phrase] }));
    if (key) {
      // Reddit: question / recommendation threads about the problem, brand-agnostic.
      problemTasks.push(
        serperOrganic(`site:reddit.com ("how" OR "best way" OR "recommend" OR "anyone using" OR "alternative") "${phrase}"`, key)
          .then((rs) => rs.map((r) => threadFromSerper(r, "problem", { mustContain: [phrase] })).filter((t): t is CommunityThread => !!t))
      );
      // Twitter/X: public posts asking about the problem (search-based, honest).
      problemTasks.push(
        serperOrganic(`${TW} ("how do you" OR "best way" OR "anyone using" OR recommend) "${phrase}"`, key)
          .then((rs) => rs.map((r) => threadFromSerper(r, "problem", { mustContain: [phrase] })).filter((t): t is CommunityThread => !!t))
      );
    }
  }

  const [compSettled, catSettled, probSettled] = await Promise.all([
    Promise.allSettled(competitorTasks),
    Promise.allSettled(categoryTasks),
    Promise.allSettled(problemTasks),
  ]);

  const compRaw = compSettled.flatMap((s) => (s.status === "fulfilled" ? s.value : []));
  const catRaw = catSettled.flatMap((s) => (s.status === "fulfilled" ? s.value : []));
  const probRaw = probSettled.flatMap((s) => (s.status === "fulfilled" ? s.value : []));

  // One shared seen-set so a thread never shows in two sections. Order matters:
  // competitor (highest signal) claims first, then problem, then category.
  const seen = new Set<string>();
  const competitorThreads = dedupeAndCap(compRaw, seen, PER_SECTION);
  const problemThreads = dedupeAndCap(probRaw, seen, PER_SECTION);
  const categoryThreads = dedupeAndCap(catRaw, seen, PER_SECTION);

  return { competitorThreads, categoryThreads, problemThreads };
}

// Cached entry point. Keyed on the listening config so it is stable per user setup
// and cheap to re-open. Best-effort: any failure yields empty sections, never throws.
export async function gatherCommunitySignals(input: ListenInput): Promise<CommunityListenResult> {
  const competitors = input.competitors.map((c) => c.trim()).filter(Boolean).sort();
  const keywords = input.keywords.map((k) => k.trim()).filter(Boolean).sort();
  const problems = refineProblemPhrases(input.problemPhrases ?? []).sort();
  const empty: CommunityListenResult = { competitorThreads: [], categoryThreads: [], problemThreads: [] };
  if (!competitors.length && !keywords.length && !problems.length && !(input.category ?? "").trim()) return empty;
  const ck = cacheKey("community-listen", "v8", input.displayName.toLowerCase(), competitors.join(","), keywords.slice(0, MAX_KEYWORDS).join(","), (input.category ?? "").toLowerCase(), problems.join(","));
  try {
    return await withCache(ck, TTL.SERPER, () => gatherUncached(input));
  } catch {
    return empty;
  }
}
