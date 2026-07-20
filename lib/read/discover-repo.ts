// Find a company's GitHub repo when the user gave only a website.
//
// The repo is the KEY to the whole wedge (resolved stargazer companies, the
// cross-relation, the account scan). A website-only read used to skip all of it.
// This recovers it: first scan the website text the read already fetched for a
// github.com link they put there themselves, then fall back to a Serper search.
//
// Real-or-absent: we only return a repo we can BOTH relate to the company AND
// confirm exists on GitHub. An unconfident guess returns {} and the read stays
// website-only. No fabrication, no "wrong Acme".

import { fetchWithRetry } from "@/lib/fetch-retry";
import { serperSearch } from "@/lib/providers/serper";

const GITHUB_API = "https://api.github.com";

export interface DiscoveredRepo {
  repo?: string; // canonical "owner/repo" when found
  source?: "site-link" | "search";
}

// Owner segments that are GitHub product/marketing paths, never a company org.
const RESERVED = new Set([
  "about", "features", "pricing", "marketplace", "sponsors", "topics", "collections",
  "trending", "login", "join", "settings", "notifications", "explore", "apps", "orgs",
  "organizations", "users", "site", "security", "readme", "contact", "enterprise",
  "customer-stories", "team", "search", "new", "dashboard", "blog", "events",
]);
// Second segments that are sub-pages of an owner, not a repo name.
const NOT_A_REPO = new Set([
  "blob", "tree", "releases", "issues", "pulls", "wiki", "actions", "projects",
  "discussions", "stargazers", "network", "graphs", "settings", "branches", "tags",
  "commits", "commit", "pull", "compare", "blame", "raw", "sponsors",
]);

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

// Is a github slug plausibly THIS company? Compare normalised tokens both ways with a
// min length so short, generic slugs do not false-match.
function related(slug: string, names: string[]): boolean {
  const a = norm(slug);
  if (a.length < 3) return false;
  for (const n of names) {
    const b = norm(n);
    if (b.length < 3) continue;
    if (a === b || a.includes(b) || b.includes(a)) return true;
  }
  return false;
}

interface Candidate { owner: string; repo?: string }

// Pull github.com/{owner}[/{repo}] candidates out of arbitrary text (markdown/HTML).
function extractCandidates(text: string): Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const re = /github\.com\/([A-Za-z0-9][A-Za-z0-9-]*)(?:\/([A-Za-z0-9._-]+))?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const owner = m[1];
    let repo = m[2] ? m[2].replace(/\.git$/i, "") : undefined;
    if (RESERVED.has(owner.toLowerCase())) continue;
    if (repo && NOT_A_REPO.has(repo.toLowerCase())) repo = undefined;
    const key = `${owner.toLowerCase()}/${(repo ?? "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ owner, repo });
    if (out.length >= 12) break;
  }
  return out;
}

function ghHeaders(pat?: string): HeadersInit {
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "DevSignal/1.0",
  };
  if (pat) h.Authorization = `Bearer ${pat}`;
  return h;
}

interface RepoHit { fullName: string; stars: number }

// Confirm a repo exists + is real (200, not archived). Returns name + stars.
async function confirmRepo(owner: string, repo: string, pat?: string): Promise<RepoHit | null> {
  try {
    const res = await fetchWithRetry(`${GITHUB_API}/repos/${owner}/${repo}`, {
      headers: ghHeaders(pat), next: { revalidate: 900 },
    });
    if (!res.ok) return null;
    const d = await res.json();
    if (d.archived || typeof d.full_name !== "string") return null;
    return { fullName: d.full_name, stars: Number(d.stargazers_count) || 0 };
  } catch { return null; }
}

// Expand an org/user to its most-starred non-fork repo (search sorts by stars).
async function topRepoForOwner(owner: string, pat?: string): Promise<RepoHit | null> {
  try {
    const q = encodeURIComponent(`user:${owner} fork:false`);
    const res = await fetchWithRetry(`${GITHUB_API}/search/repositories?q=${q}&sort=stars&order=desc&per_page=1`, {
      headers: ghHeaders(pat),
    });
    if (!res.ok) return null;
    const d = await res.json();
    const top = Array.isArray(d.items) ? d.items[0] : null;
    if (!top || typeof top.full_name !== "string") return null;
    return { fullName: top.full_name, stars: Number(top.stargazers_count) || 0 };
  } catch { return null; }
}

interface Scored extends RepoHit { exact: boolean }

const repoNameOf = (fullName: string) => fullName.split("/")[1] ?? "";
const isExact = (fullName: string, names: string[]) =>
  names.some((n) => norm(n) === norm(repoNameOf(fullName)));

// Resolve the candidates in `text` to a scored pool: each confirmed repo PLUS its
// owner's flagship (so a linked sub-repo like typesense-js still surfaces the main
// typesense/typesense). Only owners/repos that relate to the company are followed.
async function gather(text: string, names: string[], pat?: string): Promise<Scored[]> {
  const out: Scored[] = [];
  const seenRepo = new Set<string>();
  const seenOwner = new Set<string>();
  const push = (hit: RepoHit | null) => {
    if (!hit || seenRepo.has(hit.fullName.toLowerCase())) return;
    seenRepo.add(hit.fullName.toLowerCase());
    out.push({ ...hit, exact: isExact(hit.fullName, names) });
  };
  for (const c of extractCandidates(text).slice(0, 8)) {
    const ownerRelates = related(c.owner, names);
    const repoRelates = c.repo ? related(c.repo, names) : false;
    if (!ownerRelates && !repoRelates) continue;
    if (c.repo) push(await confirmRepo(c.owner, c.repo, pat));
    // Once an owner is confirmed relevant, also take its flagship by stars.
    if (!seenOwner.has(c.owner.toLowerCase())) {
      seenOwner.add(c.owner.toLowerCase());
      push(await topRepoForOwner(c.owner, pat));
    }
  }
  return out;
}

// Best = an exact-name match wins; among equals, the most stars.
function pickBest(pool: Scored[]): Scored | null {
  if (!pool.length) return null;
  return [...pool].sort((a, b) =>
    a.exact !== b.exact ? (a.exact ? -1 : 1) : b.stars - a.stars,
  )[0];
}

/**
 * Discover a company's GitHub repo from their website. Returns {} when nothing
 * confident is found (the read then stays website-only). Bounded: at most a
 * handful of GitHub lookups across both phases.
 */
export async function discoverRepo(opts: {
  website: string;
  displayName: string;
  websiteText: string;
  pat?: string;
  serperKey?: string;
}): Promise<DiscoveredRepo> {
  const { website, displayName, websiteText, pat, serperKey } = opts;
  let hostRoot = "";
  try {
    hostRoot = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`)
      .hostname.replace(/^www\./, "").split(".")[0];
  } catch { /* leave blank */ }
  const names = [displayName, hostRoot].filter((n) => n && n.length >= 3);
  if (!names.length) return {};

  // 1. Links already on their own site are the highest-confidence signal. An exact
  //    flagship match here is good enough to stop without spending a search.
  const fromSite = await gather(websiteText, names, pat);
  const siteBest = pickBest(fromSite);
  if (siteBest?.exact) return { repo: siteBest.fullName, source: "site-link" };

  // 2. Add "{company} github" search results, then rank the combined pool.
  const tagged: Array<Scored & { src: DiscoveredRepo["source"] }> = fromSite.map((s) => ({ ...s, src: "site-link" }));
  if (serperKey) {
    try {
      const resp = await serperSearch(`${displayName} github`, serperKey, { num: 8 });
      const text = resp.organic.map((o) => `${o.link} ${o.title} ${o.snippet}`).join("\n");
      const fromSearch = await gather(text, names, pat);
      const have = new Set(tagged.map((s) => s.fullName.toLowerCase()));
      for (const s of fromSearch) if (!have.has(s.fullName.toLowerCase())) tagged.push({ ...s, src: "search" });
    } catch { /* best-effort */ }
  }

  const best = pickBest(tagged);
  if (!best) return {};
  const winner = tagged.find((s) => s.fullName === best.fullName);
  return { repo: best.fullName, source: winner?.src ?? "search" };
}
