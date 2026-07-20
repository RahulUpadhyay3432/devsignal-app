// Community Pulse ingestion — reads a repo's public community from GitHub and
// writes a scan + people + themes to Supabase. Deterministic, no LLM.
//
// Runs LOCALLY (via scripts/scan-community.ts), never in a serverless route: the
// full scan makes hundreds of GitHub calls and exceeds the Vercel CPU budget.
//
// It takes the Supabase client + PAT as INJECTED deps and imports ONLY pure
// helpers (../github, ../fetch-retry, ../signal/util). It must never import a
// `server-only` module (lib/supabase, cache, llm-router, validate), or importing
// this file from the plain-node script would throw.

import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchWithRetry } from "../fetch-retry";
import { parseRepoUrl, fetchRepoMetadata, fetchContributors } from "../github";
import { resolveCompanyName, companyId } from "../signal/util";

const GITHUB_API = "https://api.github.com";
const GQL = "https://api.github.com/graphql";

const STAR_PAGES = 4;        // 400 most-recent stargazers
const ISSUE_PAGES = 3;       // up to 300 recent issues (state=all, updated in the window)
const ISSUE_WINDOW_DAYS = 180;
const COMMENT_CONCURRENCY = 6;
const TOP_PEOPLE = 50;       // how many people to enrich (name/company) + resolve to an account
const THEME_TOP = 12;

export type LadderTier = "observer" | "participant" | "contributor";

export interface CommunityPerson {
  login: string;
  name: string | null;
  companyResolved: string | null;
  accountKey: string | null;
  ladderTier: LadderTier;
  eventsCount: number;
  lastActiveAt: string | null;
  evidence: Array<{ type: string; url?: string; date?: string }>;
}

export interface CommunityTheme {
  theme: string;
  count: number;
  exampleUrls: string[];
}

export interface ScanSummary {
  repo: string;
  starsTotal: number;
  forks: number;
  openIssues: number;
  starVelocity90d: number;
  medianFirstResponseHours: number | null;
  pctAnsweredByCommunity: number | null;
  tiers: { observer: number; participant: number; contributor: number };
  people: CommunityPerson[];
  themes: CommunityTheme[];
}

// ─── local GitHub helpers (github.ts keeps its header builders private) ──────────

function ghHeaders(pat?: string, accept = "application/vnd.github.v3+json"): Record<string, string> {
  const h: Record<string, string> = { Accept: accept, "User-Agent": "DevSignal/1.0" };
  if (pat) h["Authorization"] = `Bearer ${pat}`;
  return h;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// Run an async mapper over items with a fixed concurrency ceiling (polite on the
// GitHub rate limit, and keeps the whole scan comfortably under a few minutes).
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) break;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

interface StarPerson { login: string; company: string | null; starredAt: string | null; }

// Stargazers with dates + login + company, most-recent first (GraphQL). Mirrors
// lib/read/stargazers.ts but KEEPS per-login edges instead of rolling into companies.
async function fetchStargazers(owner: string, repo: string, pat?: string): Promise<StarPerson[]> {
  const token = pat ?? process.env.GITHUB_PAT;
  if (!token) return [];
  const query = `
    query($owner:String!,$repo:String!,$cursor:String){
      repository(owner:$owner,name:$repo){
        stargazers(first:100, after:$cursor, orderBy:{field:STARRED_AT, direction:DESC}){
          edges { starredAt node { login company } }
          pageInfo { hasNextPage endCursor }
        }
      }
    }`;
  const out: StarPerson[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < STAR_PAGES; page++) {
    let json: {
      data?: { repository?: { stargazers?: { edges?: Array<{ starredAt?: string; node?: { login?: string; company?: string | null } }>; pageInfo?: { hasNextPage?: boolean; endCursor?: string } } } };
    };
    try {
      const res = await fetchWithRetry(GQL, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "User-Agent": "DevSignal/1.0" },
        body: JSON.stringify({ query, variables: { owner, repo, cursor } }),
      });
      if (!res.ok) break;
      json = await res.json();
    } catch {
      break;
    }
    const conn = json?.data?.repository?.stargazers;
    const edges = conn?.edges ?? [];
    if (edges.length === 0) break;
    for (const e of edges) {
      const login = e?.node?.login;
      if (login) out.push({ login, company: e.node?.company ?? null, starredAt: e.starredAt ?? null });
    }
    if (!conn?.pageInfo?.hasNextPage) break;
    cursor = conn.pageInfo.endCursor ?? null;
  }
  return out;
}

interface RawIssue { number: number; title: string; body: string; author: string; createdAt: string; labels: string[]; url: string; }

// Recent issues (state=all, updated within the window), PRs filtered out.
async function fetchRecentIssues(owner: string, repo: string, sinceISO: string, pat?: string): Promise<RawIssue[]> {
  const out: RawIssue[] = [];
  for (let page = 1; page <= ISSUE_PAGES; page++) {
    const url = `${GITHUB_API}/repos/${owner}/${repo}/issues?state=all&since=${sinceISO}&per_page=100&page=${page}&sort=created&direction=desc`;
    const res = await fetchWithRetry(url, { headers: ghHeaders(pat) });
    if (!res.ok) break;
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) break;
    for (const i of data as Array<Record<string, unknown>>) {
      if (i.pull_request) continue; // the issues endpoint also returns PRs
      const labels = Array.isArray(i.labels)
        ? (i.labels as Array<unknown>).map((l) => (typeof l === "string" ? l : (l as Record<string, unknown>)?.name)).filter((n): n is string => typeof n === "string")
        : [];
      out.push({
        number: Number(i.number),
        title: String(i.title ?? ""),
        body: String(i.body ?? ""),
        author: String((i.user as Record<string, unknown>)?.login ?? "unknown"),
        createdAt: String(i.created_at ?? ""),
        labels,
        url: String(i.html_url ?? ""),
      });
    }
    if (data.length < 100) break;
    await sleep(150); // polite gap between pages
  }
  return out;
}

// The first comment on an issue by someone other than the author (skip bots).
async function firstResponder(owner: string, repo: string, issue: RawIssue, pat?: string): Promise<{ responder: string; at: string; url: string } | null> {
  const url = `${GITHUB_API}/repos/${owner}/${repo}/issues/${issue.number}/comments?per_page=10`;
  const res = await fetchWithRetry(url, { headers: ghHeaders(pat) });
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data)) return null;
  for (const c of data as Array<Record<string, unknown>>) {
    const login = String((c.user as Record<string, unknown>)?.login ?? "");
    if (login && login !== issue.author && !/\[bot\]$/i.test(login)) {
      return { responder: login, at: String(c.created_at ?? ""), url: String(c.html_url ?? issue.url) };
    }
  }
  return null;
}

// Recent PR authors (contributor-tier signal), most-recent first.
async function fetchRecentPrAuthors(owner: string, repo: string, pat?: string): Promise<Array<{ login: string; createdAt: string; url: string }>> {
  const out: Array<{ login: string; createdAt: string; url: string }> = [];
  for (let page = 1; page <= 2; page++) {
    const url = `${GITHUB_API}/repos/${owner}/${repo}/pulls?state=all&per_page=100&page=${page}&sort=created&direction=desc`;
    const res = await fetchWithRetry(url, { headers: ghHeaders(pat) });
    if (!res.ok) break;
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) break;
    for (const p of data as Array<Record<string, unknown>>) {
      const login = String((p.user as Record<string, unknown>)?.login ?? "");
      if (login) out.push({ login, createdAt: String(p.created_at ?? ""), url: String(p.html_url ?? "") });
    }
    if (data.length < 100) break;
  }
  return out;
}

// Maintainer set: collaborators, or (on 403 / empty) org public members ∪ top-10 contributors.
async function maintainerSet(owner: string, repo: string, pat?: string): Promise<Set<string>> {
  const set = new Set<string>();
  const res = await fetchWithRetry(`${GITHUB_API}/repos/${owner}/${repo}/collaborators?per_page=100`, { headers: ghHeaders(pat) });
  if (res.ok) {
    const data = await res.json();
    if (Array.isArray(data)) for (const c of data) if (c?.login) set.add(String(c.login).toLowerCase());
  }
  if (set.size === 0) {
    // collaborators needs push access → 403 for most PATs. Fall back to public signals.
    const mres = await fetchWithRetry(`${GITHUB_API}/orgs/${owner}/public_members?per_page=100`, { headers: ghHeaders(pat) });
    if (mres.ok) {
      const d = await mres.json();
      if (Array.isArray(d)) for (const m of d) if (m?.login) set.add(String(m.login).toLowerCase());
    }
    try {
      const contrib = await fetchContributors(owner, repo, pat);
      for (const c of contrib.slice(0, 10)) if (c.login && c.login !== "unknown") set.add(c.login.toLowerCase());
    } catch { /* best-effort */ }
  }
  return set;
}

// Enrich a person's name + company from /users/{login} (bounded to the top people).
async function fetchUser(login: string, pat?: string): Promise<{ name: string | null; company: string | null }> {
  try {
    const res = await fetchWithRetry(`${GITHUB_API}/users/${login}`, { headers: ghHeaders(pat) });
    if (!res.ok) return { name: null, company: null };
    const d = await res.json();
    return { name: d?.name ?? null, company: d?.company ?? null };
  } catch {
    return { name: null, company: null };
  }
}

function median(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function round(n: number | null, dp = 1): number | null {
  if (n === null || !Number.isFinite(n)) return null;
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

// ─── the scan ────────────────────────────────────────────────────────────────

interface Acc {
  login: string;
  company: string | null;      // raw company string, best available (star field or /users)
  name: string | null;
  hasPR: boolean;
  issueComment: number;        // issues opened + first-answers given
  lastActive: number;          // epoch ms of the freshest event
  evidence: Array<{ type: string; url?: string; date?: string }>;
}

export async function runCommunityScan(repo: string, deps: { supa: SupabaseClient; pat?: string }): Promise<ScanSummary> {
  const { supa, pat } = deps;
  const { owner, repo: name, fullName } = parseRepoUrl(repo);
  const ownerAccountId = companyId(owner); // the repo's own org is a community member, never an outside account

  // Resolve a raw GitHub company field to a clean OUTSIDE company, or null.
  // Drops people/schools/junk (resolveCompanyName), URLs, and the repo's own org.
  const cleanCompany = (raw: string | null): string | null => {
    if (!raw || /https?:\/\//i.test(raw)) return null; // a URL is not a company name
    const resolved = resolveCompanyName(raw);
    if (!resolved || companyId(resolved) === ownerAccountId) return null;
    return resolved;
  };

  // 1. Repo snapshot.
  const meta = await fetchRepoMetadata(owner, name, pat);

  // 2. Stargazers (with dates + company), most-recent first.
  const stars = await fetchStargazers(owner, name, pat);
  const cutoff90 = Date.now() - 90 * 86_400_000;
  const starVelocity90d = stars.filter((s) => s.starredAt && Date.parse(s.starredAt) >= cutoff90).length;

  // 3. Recent issues + PRs + the maintainer set (in parallel).
  const sinceISO = new Date(Date.now() - ISSUE_WINDOW_DAYS * 86_400_000).toISOString();
  const [issues, prAuthors, maintainers] = await Promise.all([
    fetchRecentIssues(owner, name, sinceISO, pat),
    fetchRecentPrAuthors(owner, name, pat),
    maintainerSet(owner, name, pat),
  ]);

  // Merge any human-vouched maintainers (MAINTAINER_LOGINS) into the API-derived set.
  // The API set is unreliable (collaborators needs push access -> 403 -> a heuristic
  // fallback of org members + top contributors), so a human list both sharpens
  // pct_answered_by_community AND records the source so the UI can hide the stat when
  // no human has vouched. (median_first_response_hours is time-to-first-reply by anyone,
  // so it does not depend on the maintainer set and is unaffected by this merge.)
  const manualMaintainers = (process.env.MAINTAINER_LOGINS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  for (const m of manualMaintainers) maintainers.add(m);
  const maintainerSource: "api" | "api+manual" = manualMaintainers.length > 0 ? "api+manual" : "api";
  const maintainerLogins = [...maintainers].sort();

  // 4. First responder per issue (bounded concurrency).
  const responders = await mapLimit(issues, COMMENT_CONCURRENCY, (iss) => firstResponder(owner, name, iss, pat));

  // 5. Response-health metrics.
  const responseHours: number[] = [];
  let answered = 0;
  let answeredByCommunity = 0;
  responders.forEach((r, i) => {
    if (!r || !r.at) return;
    const iss = issues[i];
    const dt = (Date.parse(r.at) - Date.parse(iss.createdAt)) / 3_600_000;
    if (Number.isFinite(dt) && dt >= 0) responseHours.push(dt);
    answered++;
    if (!maintainers.has(r.responder.toLowerCase())) answeredByCommunity++;
  });
  const medianFirstResponseHours = round(median(responseHours), 1);
  const pctAnsweredByCommunity = answered > 0 ? round((answeredByCommunity / answered) * 100, 1) : null;

  // 6. Build the person ladder from every event source.
  const people = new Map<string, Acc>();
  const touch = (login: string): Acc => {
    const key = login.toLowerCase();
    let a = people.get(key);
    if (!a) { a = { login, company: null, name: null, hasPR: false, issueComment: 0, lastActive: 0, evidence: [] }; people.set(key, a); }
    return a;
  };
  const bump = (a: Acc, date?: string) => { const t = date ? Date.parse(date) : NaN; if (Number.isFinite(t) && t > a.lastActive) a.lastActive = t; };

  for (const s of stars) {
    const a = touch(s.login);
    if (!a.company && s.company) a.company = s.company;
    a.evidence.push({ type: "star", date: s.starredAt ?? undefined });
    bump(a, s.starredAt ?? undefined);
  }
  for (const iss of issues) {
    const a = touch(iss.author);
    a.issueComment++;
    a.evidence.push({ type: "issue", url: iss.url, date: iss.createdAt });
    bump(a, iss.createdAt);
  }
  responders.forEach((r) => {
    if (!r) return;
    const a = touch(r.responder);
    a.issueComment++;
    a.evidence.push({ type: "answer", url: r.url, date: r.at });
    bump(a, r.at);
  });
  for (const p of prAuthors) {
    const a = touch(p.login);
    a.hasPR = true;
    a.evidence.push({ type: "pr", url: p.url, date: p.createdAt });
    bump(a, p.createdAt);
  }

  const tierFor = (a: Acc): LadderTier =>
    a.hasPR || a.issueComment >= 3 ? "contributor" : a.issueComment >= 1 ? "participant" : "observer";

  // 7. Enrich the top people (name + company) and resolve to an account.
  const ranked = [...people.values()].sort((a, b) => b.evidence.length - a.evidence.length);
  const top = ranked.slice(0, TOP_PEOPLE);
  const enriched = await mapLimit(top, COMMENT_CONCURRENCY, (a) => fetchUser(a.login, pat));
  top.forEach((a, i) => {
    if (enriched[i].name) a.name = enriched[i].name;
    if (!a.company && enriched[i].company) a.company = enriched[i].company;
  });

  const outPeople: CommunityPerson[] = ranked.map((a) => {
    const companyResolved = cleanCompany(a.company);
    return {
      login: a.login,
      name: a.name,
      companyResolved,
      accountKey: companyResolved ? companyId(companyResolved) : null,
      ladderTier: tierFor(a),
      eventsCount: a.evidence.length,
      lastActiveAt: a.lastActive > 0 ? new Date(a.lastActive).toISOString() : null,
      evidence: a.evidence.slice(0, 12),
    };
  });

  const tiers = { observer: 0, participant: 0, contributor: 0 };
  for (const p of outPeople) tiers[p.ladderTier]++;

  // 8. Themes from issue labels (deterministic; a future LLM pass fills scans.analysis).
  const themeMap = new Map<string, { count: number; urls: string[] }>();
  for (const iss of issues) {
    for (const label of iss.labels) {
      let t = themeMap.get(label);
      if (!t) { t = { count: 0, urls: [] }; themeMap.set(label, t); }
      t.count++;
      if (t.urls.length < 3 && iss.url) t.urls.push(iss.url);
    }
  }
  const themes: CommunityTheme[] = [...themeMap.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, THEME_TOP)
    .map(([theme, v]) => ({ theme, count: v.count, exampleUrls: v.urls }));

  // 9. Persist. Idempotent per (repo, calendar day): upsert the scan, replace children.
  const scanDay = new Date().toISOString().slice(0, 10);
  const { data: scanRow, error: scanErr } = await supa
    .from("devsignal_community_scans")
    .upsert(
      {
        repo: fullName,
        scan_day: scanDay,
        scanned_at: new Date().toISOString(),
        stars_total: meta.stars,
        forks: meta.forks,
        open_issues: meta.openIssues,
        star_velocity_90d: starVelocity90d,
        median_first_response_hours: medianFirstResponseHours,
        pct_answered_by_community: pctAnsweredByCommunity,
        analysis: null,
        raw: {
          sampledStargazers: stars.length,
          issuesConsidered: issues.length,
          prAuthors: prAuthors.length,
          maintainerSource,
          maintainerLogins,
          answered,
          // Compact issue text so the local `analyze` pass can derive LLM themes from
          // Supabase alone (no GitHub re-fetch) and attach REAL issue URLs to each theme.
          issues: issues.slice(0, 150).map((i) => ({
            title: i.title,
            bodyExcerpt: (i.body || "").slice(0, 300),
            url: i.url,
            labels: i.labels,
          })),
        },
      },
      { onConflict: "repo,scan_day" },
    )
    .select("id")
    .single();
  if (scanErr || !scanRow) throw new Error(`scan upsert failed: ${scanErr?.message ?? "no row returned"}`);
  const scanId = scanRow.id as string;

  await supa.from("devsignal_community_people").delete().eq("scan_id", scanId);
  await supa.from("devsignal_community_themes").delete().eq("scan_id", scanId);

  if (outPeople.length) {
    const rows = outPeople.map((p) => ({
      scan_id: scanId,
      login: p.login,
      name: p.name,
      company_resolved: p.companyResolved,
      account_key: p.accountKey,
      ladder_tier: p.ladderTier,
      events_count: p.eventsCount,
      last_active_at: p.lastActiveAt,
      evidence: p.evidence,
    }));
    // Insert in chunks so a large community never trips a payload limit.
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await supa.from("devsignal_community_people").insert(rows.slice(i, i + 500));
      if (error) throw new Error(`people insert failed: ${error.message}`);
    }
  }
  if (themes.length) {
    const { error } = await supa.from("devsignal_community_themes").insert(
      themes.map((t) => ({ scan_id: scanId, theme: t.theme, count: t.count, example_urls: t.exampleUrls })),
    );
    if (error) throw new Error(`themes insert failed: ${error.message}`);
  }

  return {
    repo: fullName,
    starsTotal: meta.stars,
    forks: meta.forks,
    openIssues: meta.openIssues,
    starVelocity90d,
    medianFirstResponseHours,
    pctAnsweredByCommunity,
    tiers,
    people: outPeople,
    themes,
  };
}
