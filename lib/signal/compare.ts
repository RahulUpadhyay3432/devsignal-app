// Compare tab — quantitative competitor scan.
// Fetches public GitHub repo stats for your repo + 1-3 competitors, detects
// gaps, and returns structured data for the diff view. Reuses the same GitHub
// API infrastructure as the signal scanner — unbiased by construction.
// No LLM, no new data sources, no inverted numbers.

import { fetchWithRetry } from "@/lib/fetch-retry";
import { withCache, cacheKey, TTL } from "@/lib/cache";
import { parseRepo } from "./sources/github-engagement";

export interface RepoStats {
  repo: string;           // user-supplied string
  fullName: string;       // owner/name from GitHub
  stars: number;
  forks: number;
  watchers: number;
  openIssues: number;
  pushedAt: string | null;
  createdAt: string | null;
  description: string | null;
  error?: string;
}

export interface GapFlag {
  metric: "stars" | "forks" | "watchers";
  metricLabel: string;
  yours: number;
  theirs: number;
  // theirs / yours. 99 = you have zero, they don't.
  multiplier: number;
  severity: "amber" | "info";
  competitor: string; // fullName of the competitor
}

export interface CompareResult {
  your: RepoStats | null;
  competitors: RepoStats[];
  gaps: GapFlag[];
  generatedAt: string;
}

const GH = "https://api.github.com";

function ghHeaders(): Record<string, string> {
  const pat = process.env.GITHUB_PAT ?? "";
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "DevSignal",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (pat) h.Authorization = `Bearer ${pat}`;
  return h;
}

async function fetchRepoStats(repoStr: string): Promise<RepoStats> {
  const parsed = parseRepo(repoStr);
  if (!parsed) {
    return {
      repo: repoStr, fullName: repoStr, stars: 0, forks: 0, watchers: 0,
      openIssues: 0, pushedAt: null, createdAt: null, description: null,
      error: "Invalid format — use owner/repo",
    };
  }
  const { owner, repo } = parsed;
  return withCache(cacheKey("cmp", "repo", owner, repo), TTL.GITHUB_REPO, async () => {
    try {
      const r = await fetchWithRetry(`${GH}/repos/${owner}/${repo}`, { headers: ghHeaders() });
      if (r.status === 404) {
        return { repo: repoStr, fullName: `${owner}/${repo}`, stars: 0, forks: 0, watchers: 0, openIssues: 0, pushedAt: null, createdAt: null, description: null, error: "Not found or private" };
      }
      if (!r.ok) {
        return { repo: repoStr, fullName: `${owner}/${repo}`, stars: 0, forks: 0, watchers: 0, openIssues: 0, pushedAt: null, createdAt: null, description: null, error: `GitHub error ${r.status}` };
      }
      const d = await r.json();
      return {
        repo: repoStr,
        fullName: d.full_name ?? `${owner}/${repo}`,
        stars: d.stargazers_count ?? 0,
        forks: d.forks_count ?? 0,
        watchers: d.subscribers_count ?? 0,
        openIssues: d.open_issues_count ?? 0,
        pushedAt: d.pushed_at ?? null,
        createdAt: d.created_at ?? null,
        description: d.description ?? null,
      };
    } catch (err) {
      return {
        repo: repoStr, fullName: `${owner}/${repo}`, stars: 0, forks: 0,
        watchers: 0, openIssues: 0, pushedAt: null, createdAt: null,
        description: null, error: err instanceof Error ? err.message : "Fetch failed",
      };
    }
  });
}

type MetricKey = "stars" | "forks" | "watchers";
const METRICS: Array<{ key: MetricKey; label: string }> = [
  { key: "stars",    label: "Stars"    },
  { key: "forks",    label: "Forks"    },
  { key: "watchers", label: "Watchers" },
];

function detectGaps(your: RepoStats, competitors: RepoStats[]): GapFlag[] {
  const flags: GapFlag[] = [];
  for (const comp of competitors) {
    if (comp.error) continue;
    for (const { key, label } of METRICS) {
      const theirs = comp[key];
      const yours = your[key];
      if (theirs === 0) continue;
      if (yours === 0) {
        // They have it, you don't — always amber
        flags.push({ metric: key, metricLabel: label, yours, theirs, multiplier: 99, severity: "amber", competitor: comp.fullName });
        continue;
      }
      const multiplier = theirs / yours;
      if (multiplier >= 1.5) {
        // ≥3× = amber (big gap), 1.5–3× = info (trailing)
        flags.push({ metric: key, metricLabel: label, yours, theirs, multiplier, severity: multiplier >= 3 ? "amber" : "info", competitor: comp.fullName });
      }
    }
  }
  return flags.sort((a, b) => b.multiplier - a.multiplier);
}

export async function runCompare(yourRepo: string | null, competitorRepos: string[]): Promise<CompareResult> {
  const now = new Date().toISOString();
  const toFetch = [...(yourRepo ? [yourRepo] : []), ...competitorRepos.slice(0, 3)];
  const stats = await Promise.all(toFetch.map(fetchRepoStats));

  const your = yourRepo ? (stats[0] ?? null) : null;
  const competitors = yourRepo ? stats.slice(1) : stats;
  const gaps = your && !your.error ? detectGaps(your, competitors) : [];

  return { your, competitors, gaps, generatedAt: now };
}
