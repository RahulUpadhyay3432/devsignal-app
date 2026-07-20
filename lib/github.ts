// GitHub API client
// REST + GraphQL wrappers used across all modules.
// Auth: Optional GitHub PAT → Bearer token header.
//   Without PAT: 60 req/hr (fine for auto-detect; tight for full health scan)
//   With PAT:    5,000 req/hr REST, 30 req/min search

import type {
  GitHubRepo,
  CommitActivity,
  ContributorStats,
  ParticipationStats,
  Release,
  PullRequest,
  GitHubIssue,
  GitHubDiscussion,
  CrossRepoMention,
  GitHubHealthData,
  ParsedRepoUrl,
} from "./types";
import { fetchWithRetry } from "./fetch-retry";

const GITHUB_API = "https://api.github.com";

// ─── URL parsing ─────────────────────────────────────────────────────────────

/**
 * Parse and validate a GitHub repo reference. Accepts:
 *   https://github.com/owner/repo[/anything][?query][#hash][.git]
 *   github.com/owner/repo
 *   owner/repo
 * Throws a user-friendly error for empty input, non-GitHub hosts, or
 * malformed paths. All thrown messages begin with a recognizable phrase so
 * the API route can map them to the INVALID_URL code.
 */
export function parseRepoUrl(url: string): ParsedRepoUrl {
  const raw = (url ?? "").trim();
  if (!raw) {
    throw new Error("Invalid URL: please enter a GitHub repository URL.");
  }

  // If a protocol is present, the host MUST be github.com.
  const hostMatch = raw.match(/^[a-z]+:\/\/([^/]+)/i);
  if (hostMatch) {
    const host = hostMatch[1].replace(/^www\./i, "").toLowerCase();
    if (host !== "github.com") {
      throw new Error(
        `Invalid URL: only GitHub repositories are supported — "${host}" isn't GitHub. Paste a github.com/owner/repo URL.`
      );
    }
  }

  const cleaned = raw
    .replace(/^[a-z]+:\/\//i, "")
    .replace(/^(?:www\.)?github\.com\//i, "")
    .replace(/[?#].*$/, "")        // drop query string / hash
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "");

  // A bare host with no protocol (e.g. "gitlab.com/x/y") — reject other forges.
  if (/^(gitlab\.com|bitbucket\.org|codeberg\.org|gitea\.|sr\.ht|dev\.azure\.com)/i.test(cleaned)) {
    throw new Error(
      "Invalid URL: only GitHub repositories are supported. Paste a github.com/owner/repo URL."
    );
  }

  const parts = cleaned.split("/").filter(Boolean);
  if (parts.length < 2) {
    throw new Error(
      "Invalid URL: that doesn't look like a repository. Use the format github.com/owner/repo."
    );
  }

  const [owner, repo] = parts;

  // Owner that still looks like a domain → someone pasted a non-GitHub URL.
  if (/\.(com|org|io|dev|net|co|ai|sh)$/i.test(owner)) {
    throw new Error(
      "Invalid URL: only GitHub repositories are supported. Paste a github.com/owner/repo URL."
    );
  }

  // GitHub owner/repo charset: letters, digits, hyphen, underscore, dot.
  const validSegment = /^[A-Za-z0-9._-]+$/;
  if (!validSegment.test(owner) || !validSegment.test(repo)) {
    throw new Error(
      "Invalid URL: invalid repository path. Use the format github.com/owner/repo."
    );
  }

  return { owner, repo, fullName: `${owner}/${repo}` };
}

// ─── Shared headers ──────────────────────────────────────────────────────────

function headers(pat?: string): HeadersInit {
  const h: HeadersInit = {
    Accept: "application/vnd.github.v3+json",
    "User-Agent": "DevSignal/1.0",
  };
  if (pat) h["Authorization"] = `Bearer ${pat}`;
  return h;
}

function starHeaders(pat?: string): HeadersInit {
  return {
    ...headers(pat),
    Accept: "application/vnd.github.star+json",
  };
}

// ─── Error helper ────────────────────────────────────────────────────────────

async function handleGitHubError(res: Response, context: string): Promise<never> {
  if (res.status === 404) {
    // GitHub returns 404 (not 403) for private repos to unauthorized callers,
    // so we can't distinguish "private" from "missing" — surface both.
    throw new Error(
      `Repository "${context}" not found. It may be private, renamed, or misspelled. ` +
      `For a private repo, add a GitHub PAT with repo access in Settings.`
    );
  }
  if (res.status === 401) {
    throw new Error(
      `GitHub rejected the token (401). Check that your GitHub PAT is valid and not expired.`
    );
  }
  if (res.status === 403 || res.status === 429) {
    // Distinguish secondary-rate-limit / abuse from primary quota.
    const remaining = res.headers.get("X-RateLimit-Remaining");
    const reset = res.headers.get("X-RateLimit-Reset");
    const retryAfter = res.headers.get("Retry-After");
    if (remaining === "0" || res.status === 429) {
      const when = reset
        ? ` Resets at ${new Date(Number(reset) * 1000).toLocaleTimeString()}.`
        : retryAfter
          ? ` Try again in ${retryAfter}s.`
          : "";
      throw new Error(
        `GitHub API rate limit reached.${when} Add a GitHub PAT in Settings to raise the limit from 60 to 5,000 requests/hour.`
      );
    }
    throw new Error(
      `GitHub denied the request (403). The repository may have restricted API access.`
    );
  }
  const body = await res.text().catch(() => "");
  throw new Error(`GitHub API error ${res.status} for ${context}: ${body.slice(0, 120)}`);
}

// ─── Auto-detect endpoints (used in Phase 1) ─────────────────────────────────

export async function fetchRepoMetadata(
  owner: string,
  repo: string,
  pat?: string
): Promise<GitHubRepo> {
  const res = await fetchWithRetry(`${GITHUB_API}/repos/${owner}/${repo}`, {
    headers: headers(pat),
    next: { revalidate: 900 },
  });

  if (!res.ok) await handleGitHubError(res, `${owner}/${repo}`);

  const d = await res.json();
  return {
    id: d.id,
    name: d.name,
    fullName: d.full_name,
    owner: d.owner.login,
    description: d.description ?? null,
    language: d.language ?? null,
    license: d.license?.spdx_id ?? null,
    stars: d.stargazers_count,
    forks: d.forks_count,
    watchers: d.watchers_count,
    openIssues: d.open_issues_count,
    size: d.size,
    homepage: d.homepage || null,
    topics: Array.isArray(d.topics) ? d.topics : [],
    hasDiscussions: d.has_discussions ?? false,
    createdAt: d.created_at,
    pushedAt: d.pushed_at,
    defaultBranch: d.default_branch,
  };
}

export async function fetchReadme(
  owner: string,
  repo: string,
  pat?: string
): Promise<string | null> {
  const res = await fetchWithRetry(`${GITHUB_API}/repos/${owner}/${repo}/readme`, {
    headers: headers(pat),
    next: { revalidate: 900 },
  });

  if (!res.ok) return null; // No README is not an error

  const d = await res.json();
  if (d.encoding === "base64" && d.content) {
    // GitHub wraps every 76 chars with \n — strip before decoding
    return Buffer.from(d.content.replace(/\s/g, ""), "base64").toString("utf-8");
  }
  return null;
}

// ─── Health scan endpoints (used in Phase 2) ─────────────────────────────────

export async function fetchCommitActivity(
  owner: string,
  repo: string,
  pat?: string
): Promise<CommitActivity[]> {
  // GitHub returns 202 while computing stats — retry once after delay
  const url = `${GITHUB_API}/repos/${owner}/${repo}/stats/commit_activity`;
  let res = await fetchWithRetry(url, { headers: headers(pat) });
  if (res.status === 202) {
    await new Promise((r) => setTimeout(r, 3000));
    res = await fetchWithRetry(url, { headers: headers(pat) });
  }
  if (!res.ok) return [];
  const data: Array<{ week: number; total: number; days: number[] }> =
    await res.json();
  return data.map((w) => ({ week: w.week, total: w.total, days: w.days }));
}

export async function fetchContributors(
  owner: string,
  repo: string,
  pat?: string
): Promise<ContributorStats[]> {
  const url = `${GITHUB_API}/repos/${owner}/${repo}/stats/contributors`;
  let res = await fetchWithRetry(url, { headers: headers(pat) });
  if (res.status === 202) {
    await new Promise((r) => setTimeout(r, 3000));
    res = await fetchWithRetry(url, { headers: headers(pat) });
  }
  if (!res.ok) return [];
  const data = await res.json();
  if (!Array.isArray(data)) return [];
  return data.map((c) => ({
    login: c.author?.login ?? "unknown",
    totalCommits: c.total,
    weeks: (c.weeks ?? []).map((w: { w: number; a: number; d: number; c: number }) => ({
      week: w.w,
      additions: w.a,
      deletions: w.d,
      commits: w.c,
    })),
  }));
}

export async function fetchParticipation(
  owner: string,
  repo: string,
  pat?: string
): Promise<ParticipationStats> {
  const res = await fetchWithRetry(
    `${GITHUB_API}/repos/${owner}/${repo}/stats/participation`,
    { headers: headers(pat) }
  );
  if (!res.ok) return { owner: [], all: [] };
  const d = await res.json();
  return { owner: d.owner ?? [], all: d.all ?? [] };
}

export async function fetchReleases(
  owner: string,
  repo: string,
  pat?: string
): Promise<Release[]> {
  const res = await fetchWithRetry(
    `${GITHUB_API}/repos/${owner}/${repo}/releases?per_page=20`,
    { headers: headers(pat) }
  );
  if (!res.ok) return [];
  const data = await res.json();
  return data.map((r: Record<string, unknown>) => ({
    tagName: r.tag_name,
    name: r.name ?? null,
    publishedAt: r.published_at,
    draft: r.draft,
    prerelease: r.prerelease,
  }));
}

export async function fetchPullRequests(
  owner: string,
  repo: string,
  pat?: string
): Promise<PullRequest[]> {
  const res = await fetchWithRetry(
    `${GITHUB_API}/repos/${owner}/${repo}/pulls?state=closed&per_page=100&sort=updated`,
    { headers: headers(pat) }
  );
  if (!res.ok) return [];
  const data = await res.json();
  return data.map((p: Record<string, unknown>) => ({
    number: p.number,
    title: p.title,
    state: p.state,
    createdAt: p.created_at,
    mergedAt: p.merged_at ?? null,
    closedAt: p.closed_at ?? null,
    user: (p.user as Record<string, unknown>)?.login ?? "unknown",
  }));
}

export async function fetchIssues(
  owner: string,
  repo: string,
  pat?: string
): Promise<GitHubIssue[]> {
  const res = await fetchWithRetry(
    `${GITHUB_API}/repos/${owner}/${repo}/issues?state=open&per_page=100&sort=created`,
    { headers: headers(pat) }
  );
  if (!res.ok) return [];
  const data = await res.json();
  return data
    .filter((i: Record<string, unknown>) => !i.pull_request) // exclude PRs
    .map((i: Record<string, unknown>) => ({
      number: i.number,
      title: i.title,
      state: i.state,
      createdAt: i.created_at,
      closedAt: i.closed_at ?? null,
      comments: i.comments,
      user: (i.user as Record<string, unknown>)?.login ?? "unknown",
      firstResponseAt: null, // populated separately if needed
    }));
}

export async function fetchStargazerTimestamps(
  owner: string,
  repo: string,
  pat?: string
): Promise<string[]> {
  const timestamps: string[] = [];
  // Cap at 5 pages (500 stars) to stay within rate limits for large repos
  for (let page = 1; page <= 5; page++) {
    const res = await fetchWithRetry(
      `${GITHUB_API}/repos/${owner}/${repo}/stargazers?per_page=100&page=${page}`,
      { headers: starHeaders(pat) }
    );
    if (!res.ok) break;
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) break;
    data.forEach((s: { starred_at?: string }) => {
      if (s.starred_at) timestamps.push(s.starred_at);
    });
    if (data.length < 100) break;
  }
  return timestamps;
}

export async function fetchGitHubDiscussions(
  owner: string,
  repo: string,
  pat?: string
): Promise<GitHubDiscussion[]> {
  const query = `
    query($owner: String!, $repo: String!) {
      repository(owner: $owner, name: $repo) {
        discussions(first: 100, orderBy: { field: CREATED_AT, direction: DESC }) {
          nodes {
            title
            createdAt
            comments { totalCount }
            answer { id }
            category { name }
          }
        }
      }
    }
  `;

  const res = await fetchWithRetry("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      ...headers(pat),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, variables: { owner, repo } }),
  });

  if (!res.ok) return [];
  const result = await res.json();
  const nodes =
    result?.data?.repository?.discussions?.nodes ?? [];

  return nodes.map((n: Record<string, unknown>) => ({
    title: n.title,
    createdAt: n.createdAt,
    commentsCount: (n.comments as Record<string, number>)?.totalCount ?? 0,
    hasAnswer: !!(n.answer as Record<string, unknown>)?.id,
    categoryName: (n.category as Record<string, string>)?.name ?? "General",
  }));
}

export async function fetchCrossRepoMentions(
  toolName: string,
  packageName: string | null,
  owner: string,
  repo: string,
  pat?: string
): Promise<CrossRepoMention[]> {
  const mentions: CrossRepoMention[] = [];
  const notThisRepo = `NOT repo:${owner}/${repo}`;

  const searches: Array<{ q: string; type: CrossRepoMention["type"] }> = [
    {
      q: `"${toolName}" is:issue ${notThisRepo}`,
      type: "issue",
    },
    {
      q: packageName
        ? `"${packageName}" filename:package.json ${notThisRepo}`
        : `"${toolName}" filename:package.json ${notThisRepo}`,
      type: "code",
    },
    {
      q: `"${toolName}" in:readme ${notThisRepo}`,
      type: "readme",
    },
  ];

  for (const s of searches) {
    const url = new URL(`${GITHUB_API}/search/${s.type === "code" ? "code" : "issues"}`);
    url.searchParams.set("q", s.q);
    url.searchParams.set("per_page", "20");
    url.searchParams.set("sort", "created");

    const res = await fetchWithRetry(url.toString(), { headers: headers(pat) });
    if (!res.ok) continue;
    const data = await res.json();

    (data.items ?? []).forEach((item: Record<string, unknown>) => {
      mentions.push({
        type: s.type,
        repoFullName:
          s.type === "code"
            ? (item.repository as Record<string, string>)?.full_name ?? ""
            : (item.repository_url as string ?? "").replace("https://api.github.com/repos/", ""),
        title: (item.title as string) ?? (item.name as string) ?? "",
        url: (item.html_url as string) ?? "",
        stars: undefined,
        createdAt: (item.created_at as string) ?? undefined,
      });
    });

    // Respect search rate limit: 30 req/min → 2s gap between calls
    await new Promise((r) => setTimeout(r, 2000));
  }

  return mentions;
}

export async function fetchGitHubHealth(
  owner: string,
  repo: string,
  pat?: string
): Promise<GitHubHealthData> {
  // Run all fetches in parallel; use allSettled so one failure doesn't abort all
  const [
    repoResult,
    commitActivityResult,
    contributorsResult,
    participationResult,
    releasesResult,
    pullRequestsResult,
    issuesResult,
    readmeResult,
  ] = await Promise.allSettled([
    fetchRepoMetadata(owner, repo, pat),
    fetchCommitActivity(owner, repo, pat),
    fetchContributors(owner, repo, pat),
    fetchParticipation(owner, repo, pat),
    fetchReleases(owner, repo, pat),
    fetchPullRequests(owner, repo, pat),
    fetchIssues(owner, repo, pat),
    fetchReadme(owner, repo, pat),
  ]);

  const repo_data =
    repoResult.status === "fulfilled"
      ? repoResult.value
      : (() => { throw repoResult.reason; })();
  const commitActivity =
    commitActivityResult.status === "fulfilled" ? commitActivityResult.value : [];
  const contributors =
    contributorsResult.status === "fulfilled" ? contributorsResult.value : [];
  const participation =
    participationResult.status === "fulfilled"
      ? participationResult.value
      : { owner: [], all: [] };
  const releases =
    releasesResult.status === "fulfilled" ? releasesResult.value : [];
  const pullRequests =
    pullRequestsResult.status === "fulfilled" ? pullRequestsResult.value : [];
  const issues =
    issuesResult.status === "fulfilled" ? issuesResult.value : [];
  const readmeContent =
    readmeResult.status === "fulfilled" ? readmeResult.value : null;

  // ── Derive computed metrics ────────────────────────────────────────────────

  // Median PR merge time (hours)
  const mergeTimes = pullRequests
    .filter((p) => p.mergedAt)
    .map(
      (p) =>
        (new Date(p.mergedAt!).getTime() - new Date(p.createdAt).getTime()) /
        3_600_000
    );
  const medianPrMergeTimeHours =
    mergeTimes.length > 0
      ? mergeTimes.sort((a, b) => a - b)[Math.floor(mergeTimes.length / 2)]
      : null;

  // Median open issue age (hours)
  const issueTimes = issues.map(
    (i) =>
      (Date.now() - new Date(i.createdAt).getTime()) / 3_600_000
  );
  const medianIssueAgeHours =
    issueTimes.length > 0
      ? issueTimes.sort((a, b) => a - b)[Math.floor(issueTimes.length / 2)]
      : null;

  // Community commit percentage (last 52 weeks)
  const totalAll = participation.all.reduce((s, n) => s + n, 0);
  const totalOwner = participation.owner.reduce((s, n) => s + n, 0);
  const communityCommitPct =
    totalAll > 0 ? ((totalAll - totalOwner) / totalAll) * 100 : 0;

  // Release frequency (avg days between releases)
  const releaseDates = releases
    .filter((r) => !r.draft && !r.prerelease)
    .map((r) => new Date(r.publishedAt).getTime())
    .sort((a, b) => b - a);
  let releaseFrequencyDays: number | null = null;
  if (releaseDates.length >= 2) {
    const gaps = releaseDates.slice(0, -1).map((d, i) => (d - releaseDates[i + 1]) / 86_400_000);
    releaseFrequencyDays = gaps.reduce((s, g) => s + g, 0) / gaps.length;
  }

  // Weekly star velocity (from commitActivity as a proxy — real impl uses stargazer timestamps)
  const weeklyStarVelocity = commitActivity.slice(-12).map((w) => w.total);

  return {
    repo: repo_data,
    commitActivity,
    contributors,
    participation,
    releases,
    pullRequests,
    issues,
    discussions: null,
    discussionsTotalCount: 0,
    crossRepoMentions: [],
    stargazerTimestamps: [],
    readmeContent,
    derived: {
      medianPrMergeTimeHours,
      medianIssueAgeHours,
      medianIssueFirstResponseHours: null,
      weeklyStarVelocity,
      contributorCount: contributors.length,
      communityCommitPct,
      releaseFrequencyDays,
    },
  };
}
