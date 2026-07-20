// Signal source: direct engagement with your repo — the highest-intent signal.
// Pulls recent stargazers + forkers, resolves each to a company (GitHub company
// field, then corporate email/blog domain), drops individuals and your own org/
// employees, and surfaces the company-affiliated ones as prospect accounts.
//
// PRIMARY feed when an ICP repo is set; HN-hiring stays as the secondary source.
// Implements SignalSource. Requires GITHUB_PAT (same token the repo scorer uses);
// degrades to empty (HN-only) if the token or repo is missing or the API errors.

import { fetchWithRetry } from "@/lib/fetch-retry";
import { withCache, cacheKey, TTL } from "@/lib/cache";
import type { ICP, DiscoveredAccount, SignalSource, SignalFamily, Evidence } from "../types";
import { matchKeywords, companyId, resolveCompanyName } from "../util";

const GH = "https://api.github.com";
const STAR_ACCEPT = "application/vnd.github.star+json";
const MAX_ENGAGERS = 45; // cap profile lookups so a scan stays well inside 30s

const FREE_EMAIL = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "hotmail.com", "outlook.com",
  "live.com", "msn.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me",
  "protonmail.com", "pm.me", "gmx.com", "gmx.net", "fastmail.com", "hey.com", "qq.com",
  "163.com", "126.com", "yandex.com", "mail.com", "zoho.com", "duck.com", "tutanota.com",
]);
interface GHUser { login?: string; name?: string; company?: string; email?: string; bio?: string; blog?: string; location?: string }
interface Engager { login: string; type: "star" | "fork" | "contributor"; at?: string }

// Per engager-type: the evidence source slug + the human verb. Contributors are the
// highest intent (they wrote code for your repo), then forks (cloned it), then stars.
const EV_META: Record<Engager["type"], { source: string; label: string; verb: string }> = {
  contributor: { source: "github-contributors", label: "contributed to", verb: "Contributed to" },
  fork: { source: "github-forks", label: "forked", verb: "Forked" },
  star: { source: "github-stars", label: "starred", verb: "Starred" },
};

function ghHeaders(pat: string, accept = "application/vnd.github+json"): Record<string, string> {
  return { Authorization: `Bearer ${pat}`, Accept: accept, "User-Agent": "DevSignal", "X-GitHub-Api-Version": "2022-11-28" };
}

export function parseRepo(input?: string): { owner: string; repo: string } | null {
  if (!input) return null;
  const cleaned = String(input).trim()
    .replace(/^https?:\/\//i, "").replace(/^(?:www\.)?github\.com\//i, "")
    .replace(/\.git$/i, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
  const parts = cleaned.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const [owner, repo] = parts;
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
  return { owner, repo };
}

// Bot logins to exclude from contributors (many are typed "User" with no [bot] suffix).
const BOT_LOGIN = /(\[bot\]$|-bot$|^bot-|^(dependabot|renovate|renovatebot|github-actions|greenkeeper|codecov|snyk-bot|mergify|allcontributors|imgbot|deepsource|sonarcloud)$)/i;

const normTok = (s?: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const normCompany = (raw?: string) => (raw || "").replace(/^@/, "").replace(/\s+/g, " ").trim();

function emailDomain(email?: string): string | null {
  if (!email) return null;
  const m = String(email).toLowerCase().match(/@([a-z0-9.-]+\.[a-z]{2,})$/);
  if (!m) return null;
  return FREE_EMAIL.has(m[1]) ? null : m[1];
}
function hostFrom(blog?: string): string | null {
  if (!blog) return null;
  let u = String(blog).trim();
  if (!/^https?:\/\//i.test(u)) u = "https://" + u;
  try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; }
}
function domainToName(domain: string): string {
  return domain.split(".")[0].split(/[-_]/).map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
}
// Friendly display name for a competitor from its repo name ("debezium" → "Debezium").
function repoToName(repo: string): string {
  return repo.split(/[-_.]/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ") || repo;
}

// ─── GitHub fetches (cached) ──────────────────────────────────────────────────

async function recentStargazers(owner: string, repo: string, pat: string, limit = 30): Promise<Engager[]> {
  return withCache(cacheKey("sig", "ghe", "stars", owner, repo), TTL.GITHUB_SEARCH, async () => {
    const base = `${GH}/repos/${owner}/${repo}/stargazers?per_page=100`;
    const first = await fetchWithRetry(`${base}&page=1`, { headers: ghHeaders(pat, STAR_ACCEPT) });
    if (!first.ok) return [];
    const last = (first.headers.get("link") || "").match(/[?&]page=(\d+)>;\s*rel="last"/)?.[1];
    let res = first;
    if (last && last !== "1") {
      const r = await fetchWithRetry(`${base}&page=${last}`, { headers: ghHeaders(pat, STAR_ACCEPT) });
      if (r.ok) res = r;
    }
    const data = await res.json();
    const items: Array<{ starred_at?: string; user?: { login?: string } }> = Array.isArray(data) ? data : [];
    // stargazers come oldest→newest; the last page reversed = most recent first
    const out: Engager[] = [];
    for (const s of items.reverse()) {
      const login = s.user?.login;
      if (login) out.push({ login, type: "star", at: s.starred_at });
    }
    return out.slice(0, limit);
  });
}

async function recentForks(owner: string, repo: string, pat: string, limit = 25): Promise<Engager[]> {
  return withCache(cacheKey("sig", "ghe", "forks", owner, repo), TTL.GITHUB_SEARCH, async () => {
    const r = await fetchWithRetry(`${GH}/repos/${owner}/${repo}/forks?sort=newest&per_page=100`, { headers: ghHeaders(pat) });
    if (!r.ok) return [];
    const data = await r.json();
    const items: Array<{ owner?: { login?: string }; created_at?: string }> = Array.isArray(data) ? data : [];
    const out: Engager[] = [];
    for (const f of items) {
      const login = f.owner?.login;
      if (login) out.push({ login, type: "fork", at: f.created_at });
    }
    return out.slice(0, limit);
  });
}

// Recent contributors — engineers who wrote code for the repo. The API returns them
// sorted by contribution count desc; each resolves to a company like any other engager.
async function recentContributors(owner: string, repo: string, pat: string, limit = 20): Promise<Engager[]> {
  return withCache(cacheKey("sig", "ghe", "contrib2", owner, repo), TTL.GITHUB_SEARCH, async () => {
    const r = await fetchWithRetry(`${GH}/repos/${owner}/${repo}/contributors?per_page=${limit}`, { headers: ghHeaders(pat) });
    if (!r.ok) return [];
    const data = await r.json();
    const items: Array<{ login?: string; type?: string }> = Array.isArray(data) ? data : [];
    const out: Engager[] = [];
    for (const c of items) {
      // Drop bots: an automated dependency/CI bot committing is not a buying signal.
      // Many bots ("renovate-bot", "prisma-bot") are typed "User" and lack a [bot] suffix.
      if (c.login && c.type !== "Bot" && !BOT_LOGIN.test(c.login)) out.push({ login: c.login, type: "contributor" });
    }
    return out.slice(0, limit);
  });
}

async function fetchProfile(login: string, pat: string): Promise<GHUser | null> {
  return withCache(cacheKey("sig", "ghe", "user", login), TTL.JINA, async () => {
    const r = await fetchWithRetry(`${GH}/users/${login}`, { headers: ghHeaders(pat) });
    if (!r.ok) return null;
    return r.json();
  });
}

// The repo owner's identity tokens — used to never surface your own org/team.
async function ownerIdentity(owner: string, pat: string): Promise<{ names: Set<string>; domains: Set<string> }> {
  const p = await fetchProfile(owner, pat);
  const names = new Set<string>([normTok(owner)]);
  if (p?.name) names.add(normTok(p.name));
  if (p?.company) names.add(normTok(normCompany(p.company)));
  const domains = new Set<string>();
  const ed = emailDomain(p?.email); if (ed) domains.add(ed);
  const bd = hostFrom(p?.blog); if (bd && !FREE_EMAIL.has(bd)) domains.add(bd);
  return { names, domains };
}

function isOwnOrg(login: string, p: GHUser, oi: { names: Set<string>; domains: Set<string> }): boolean {
  if (oi.names.has(normTok(login))) return true;                 // the owner themselves
  const c = normTok(normCompany(p.company));
  if (c && oi.names.has(c)) return true;                          // lists the owner as their company (employee)
  const ed = emailDomain(p.email); if (ed && oi.domains.has(ed)) return true; // same corporate email
  const bd = hostFrom(p.blog); if (bd && oi.domains.has(bd)) return true;     // same company site
  return false;
}

async function mapInBatches<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...await Promise.all(items.slice(i, i + size).map(fn)));
  }
  return out;
}

// ─── Source ───────────────────────────────────────────────────────────────────

// Options for a competitor-audience scan: point the same engagement pipeline at a
// DIFFERENT repo and tag every account it produces as competitor-provenance.
interface EngagementOpts {
  repoOverride?: { owner: string; repo: string };
  provenance?: "competitor";
  competitorName?: string;
}

async function discoverEngagement(icp: ICP, opts: EngagementOpts = {}) {
  const pat = process.env.GITHUB_PAT || "";
  const parsed = opts.repoOverride ?? parseRepo(icp.repo);
  if (!pat || !parsed) return { accounts: [] as DiscoveredAccount[], sourceLabel: "", sourceId: "none" };
  const { owner, repo } = parsed;
  const isComp = opts.provenance === "competitor";
  const compName = isComp ? (opts.competitorName || repoToName(repo)) : "";
  const tag = isComp ? ":competitor" : ""; // appended to evidence.source so provenance survives the merge

  {
    try {
      // Contributors are only fetched for YOUR OWN repo — a competitor-audience scan
      // wants who ENGAGES the rival, not who builds it.
      const [contributors, forks, stars, ownerId] = await Promise.all([
        isComp ? Promise.resolve([] as Engager[]) : recentContributors(owner, repo, pat),
        recentForks(owner, repo, pat),
        recentStargazers(owner, repo, pat),
        ownerIdentity(owner, pat),
      ]);

      // Highest intent first (contributor > fork > star) so a company seen via several
      // keeps its strongest provenance.
      const engagers: Engager[] = [];
      const seen = new Set<string>();
      for (const e of [...contributors, ...forks, ...stars]) {
        if (seen.has(e.login)) continue;
        seen.add(e.login);
        engagers.push(e);
      }

      const profiles = await mapInBatches(engagers.slice(0, MAX_ENGAGERS), 9, async (e) => ({ e, p: await fetchProfile(e.login, pat) }));

      const MAX_EVIDENCE = 6; // engineers rolled up per company before we cap
      const byCompany = new Map<string, DiscoveredAccount>();
      for (const { e, p } of profiles) {
        if (!p) continue;
        if (isOwnOrg(e.login, p, ownerId)) continue; // never surface your own team

        // Resolve to a sellable company: GitHub company field → corporate email
        // domain. A person / bio / school resolves to null, so they're rolled up
        // by domain or dropped — never surfaced as an account (spec §2).
        const resolved = resolveCompanyName(p.company || "");
        const emailDom = emailDomain(p.email);
        const companyName = resolved ?? (emailDom ? domainToName(emailDom) : null);
        if (!companyName) continue;
        if (ownerId.names.has(normTok(companyName))) continue; // the company is the repo owner

        const id = companyId(companyName);
        const text = `${companyName} ${p.bio ?? ""} ${p.location ?? ""}`.trim();
        const matched = matchKeywords(text, icp.keywords);
        const bd = hostFrom(p.blog);
        const profileUrl = bd && !FREE_EMAIL.has(bd)
          ? (/^https?:\/\//i.test(p.blog!) ? p.blog! : `https://${p.blog}`)
          : `https://github.com/${e.login}`;

        const meta = EV_META[e.type];
        const ev: Evidence = {
          source: `${meta.source}${tag}`,
          kind: "engagement",
          label: meta.label,
          detail: `@${e.login}${p.name ? ` (${p.name})` : ""}`,
          url: profileUrl,
          postingId: `gh:${e.type}:${e.login}`,
          matchedKeywords: matched,
          at: e.at,
        };

        const existing = byCompany.get(id);
        if (existing) {
          if (existing.evidence.length < MAX_EVIDENCE) existing.evidence.push(ev);
          existing.matchedKeywords = Array.from(new Set([...existing.matchedKeywords, ...matched]));
          if (matched.length && !existing.families.includes("keyword")) existing.families.push("keyword");
          existing.signals = Array.from(new Set([...existing.signals, e.type, ...matched.map((k) => `kw:${k.toLowerCase()}`)]));
          continue;
        }

        const families: SignalFamily[] = ["engagement"];
        if (matched.length) families.push("keyword");
        const verb = meta.verb;
        const target = isComp ? compName : "your repo";
        byCompany.set(id, {
          id,
          name: companyName,
          role: `${verb} ${target} · @${e.login}${p.name ? ` (${p.name})` : ""}`,
          remote: false,
          url: profileUrl,
          source: ev.source,
          // Competitor-audience engagement is an in-market prospect to WIN, not a
          // warm account of your own — tier "new" (discoverAll re-tiers on merge too).
          tier: isComp ? "new" : "warm",
          evidence: [ev],
          postingId: ev.postingId,
          summary: isComp ? `${verb} ${compName}, your competitor` : `${verb} your repo`,
          text,
          signals: ["engagement", e.type, ...(isComp ? ["competitor"] : []), ...matched.map((k) => `kw:${k.toLowerCase()}`)],
          families,
          matchedKeywords: matched,
        });
      }

      // Roll-up summary: when several engineers from one company engaged, say so
      // (volume = stronger intent), and prefer fork provenance if any fork present.
      for (const a of byCompany.values()) {
        const n = a.evidence.length;
        if (n > 1) {
          a.role = `${n} engineers ${isComp ? `engaged ${compName}` : "engaged"} · ${a.evidence.slice(0, 2).map((x) => x.detail.split(" ")[0]).join(", ")}${n > 2 ? " +" + (n - 2) : ""}`;
          a.summary = isComp ? `${n} engineers from ${a.name} engaged ${compName}` : `${n} engineers from ${a.name} engaged your repo`;
        }
        // Prefer the strongest provenance: contributor > fork (> star, the default).
        if (a.evidence.some((x) => x.source.startsWith("github-contributors"))) a.source = `github-contributors${tag}`;
        else if (a.evidence.some((x) => x.source.startsWith("github-forks"))) a.source = `github-forks${tag}`;
      }

      return {
        accounts: [...byCompany.values()],
        sourceLabel: isComp ? `${compName} (competitor) engagement` : `github.com/${owner}/${repo} engagement`,
        sourceId: `gh:${owner}/${repo}${tag}`,
      };
    } catch (err) {
      console.warn("[github-engagement]", err instanceof Error ? err.message : err);
      return { accounts: [], sourceLabel: "", sourceId: "error" };
    }
  }
}

export const githubEngagementSource: SignalSource = {
  id: "github-engagement",
  label: "GitHub repo engagement",
  discover: (icp) => discoverEngagement(icp),
};

// Competitor-audience source: scans a competitor's repo and tags every account it
// produces as competitor-provenance (tier "new" — an in-market prospect to win).
export function createGitHubEngagementSource(repoStr: string, provenance: "competitor"): SignalSource {
  const parsed = parseRepo(repoStr);
  const name = parsed ? repoToName(parsed.repo) : repoStr;
  return {
    id: `github-engagement:${provenance}:${repoStr}`,
    label: `${name} (${provenance}) engagement`,
    discover: parsed
      ? (icp) => discoverEngagement(icp, { repoOverride: parsed, provenance, competitorName: name })
      : async () => ({ accounts: [], sourceLabel: "", sourceId: "none" }),
  };
}
