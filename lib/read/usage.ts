// "Who runs it" — the cross-related usage signal (the wedge proof).
//
// GitHub code search for references to the tool in the files that prove real
// adoption: infra/config for tools you RUN (Dockerfile, docker-compose, CI
// workflows, Terraform, helm/k8s yaml), or dependency manifests for libraries
// you IMPORT (package.json, go.mod, requirements.txt). The result repos are
// gated deterministically, then their owners are resolved to companies with the
// SAME resolver the stargazers use — so a usage-company and a stargazer-company
// share one canonical id and can be cross-related. No LLM anywhere in this path.
//
// Honest by construction: code search is rate-limited (10 req/min), indexes the
// default branch only, and needs a token. Any failure degrades to available:false
// and the read simply omits the band. Never fabricates a company or a reference.

import { fetchWithRetry } from "@/lib/fetch-retry";
import { resolveCompanyName, companyId } from "@/lib/signal/util";
import type { RepoCategory } from "./sources";
import type { ReadUsage, ReadUsageCompany, ReadCompany } from "./types";

const SEARCH = "https://api.github.com/search/code";
const REST = "https://api.github.com";
const MAX_OWNERS = 40; // cap profile lookups (core REST, 5k/hr — but stay tight)

type Profile = "run" | "import";

// data / devops / cli / api tools are deployed and RUN → search infra/config.
// frontend / ai libraries are IMPORTED → search dependency manifests.
function profileFor(category: RepoCategory): Profile {
  return category === "frontend" || category === "ai" ? "import" : "run";
}

// File scopes per profile. The SIGNATURE (not the bare name) is the search term;
// scoping to the file that proves adoption keeps precision high.
const RUN_SCOPES = [
  "filename:docker-compose.yml",
  "filename:docker-compose.yaml",
  "path:.github/workflows",
  "extension:tf",
  "filename:values.yaml",
];
const IMPORT_SCOPES = [
  "filename:package.json",
  "filename:go.mod",
  "filename:requirements.txt",
  "filename:pyproject.toml",
];

// Generic names collide badly in code search ("go", "api", "data" match
// everything). Bare-token terms must be distinctive; path-like signatures
// (image refs, module paths) are inherently specific and always allowed.
const COMMON = new Set([
  "go", "api", "app", "web", "cli", "data", "core", "test", "demo", "node",
  "java", "ruby", "rust", "code", "main", "util", "base", "lib", "sdk", "kit",
  "dev", "ops", "auth", "db", "ui", "ml", "ai", "io", "js", "ts", "py",
]);
function isDistinctive(name: string): boolean {
  const n = name.toLowerCase().trim();
  return n.length >= 4 && !COMMON.has(n);
}

// Derive the tool's RUN SIGNATURE (container image refs) or IMPORT SIGNATURE
// (package / module names) from the README. Searching the signature instead of
// the bare name is what makes this honest: a repo with `image: olakego/olake` in
// its compose file genuinely runs the tool; a repo that merely contains the
// token "olake" in some yaml does not. Returns [] when nothing derivable — in
// which case we surface NO usage rather than a noisy bare-name search.
export function deriveUsageSignatures(
  readme: string | null,
  owner: string,
  repo: string,
  displayName: string,
  profile: Profile,
): string[] {
  const text = readme ?? "";
  const slug = displayName.toLowerCase().replace(/[^a-z0-9]/g, "");
  const ownerSlug = owner.toLowerCase().replace(/[^a-z0-9]/g, "");
  const out = new Set<string>();

  if (profile === "run") {
    // ghcr.io/<path>, `docker run|pull <img>`, `image: <img>` — keep only those
    // that reference THIS tool (contain its slug or owner), drop postgres/redis/etc.
    const re = /ghcr\.io\/[a-z0-9._/-]+|(?:docker\s+(?:run|pull)\s+|image:\s*)["']?[a-z0-9][a-z0-9._/-]+/gi;
    for (let c of text.match(re) ?? []) {
      c = c.replace(/^(?:docker\s+(?:run|pull)\s+|image:\s*)/i, "").replace(/["']/g, "").trim().split(/\s/)[0];
      c = c.replace(/:[\w.-]+$/, ""); // strip :tag
      const lc = c.toLowerCase();
      if (c.includes("/") && (lc.includes(slug) || lc.includes(ownerSlug))) out.add(c);
    }
    // Conventional publishing paths (used when the README doesn't spell the image
    // out). Distinctive — they carry owner + repo — so they stay precise: a repo
    // that doesn't publish there simply returns nothing (honest), never noise.
    out.add(`ghcr.io/${owner.toLowerCase()}/${repo.toLowerCase()}`);
    out.add(`${owner.toLowerCase()}/${repo.toLowerCase()}`);
  } else {
    const npm = text.match(/(?:npm i(?:nstall)?|yarn add|pnpm add|pnpm i)\s+(@?[a-z0-9._/-]+)/i);
    const pip = text.match(/pip install\s+([a-z0-9._-]+)/i);
    const go = text.match(/go get\s+([a-z0-9./-]+)/i);
    if (npm) out.add(npm[1]);
    if (pip) out.add(pip[1]);
    if (go) out.add(go[1]);
    out.add(`github.com/${owner}/${repo}`); // Go module default
    out.add(displayName.toLowerCase());       // repo-name-as-package default
  }

  // Path-like signatures (contain "/") are always specific; bare names must pass
  // the distinctiveness gate. Most-specific first.
  return [...out]
    .filter((t) => t.includes("/") || isDistinctive(t))
    .sort((a, b) => Number(b.includes("/")) - Number(a.includes("/")) || b.length - a.length);
}

interface CodeRepo { full_name?: string; fork?: boolean; owner?: { login?: string; type?: string } }
interface CodeItem { repository?: CodeRepo }

async function searchCode(query: string, token: string): Promise<CodeItem[]> {
  try {
    const res = await fetchWithRetry(`${SEARCH}?q=${encodeURIComponent(query)}&per_page=100`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "DevSignal/1.0",
      },
    });
    if (!res.ok) return [];
    const json = await res.json() as { items?: CodeItem[] };
    return json.items ?? [];
  } catch {
    return [];
  }
}

// Resolve one owner login to a company. ORGANIZATIONS ONLY: a company that runs
// your tool puts it in an org's infra repo — that's the trustworthy signal. A
// personal repo whose owner merely lists an employer is not adoption (and is the
// dominant source of false positives), so users are dropped entirely.
async function resolveOwner(
  login: string,
  refs: number,
  sampleRepo: string,
  token: string,
): Promise<ReadUsageCompany | null> {
  try {
    const res = await fetchWithRetry(`${REST}/users/${encodeURIComponent(login)}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "DevSignal/1.0" },
    });
    if (!res.ok) return null;
    const p = await res.json() as { type?: string; name?: string | null; company?: string | null };
    if (p.type !== "Organization") return null; // org-owned repos only

    const name = (p.name && p.name.trim()) ? p.name.trim().slice(0, 56) : login;
    if (!name || name.length < 2) return null;
    // Guard: an org whose display name is itself a person/school slips through rarely.
    if (resolveCompanyName(name) === null && !/^[a-z0-9][a-z0-9 .&-]+$/i.test(name)) return null;
    return { name, references: refs, sampleRepo };
  } catch {
    return null;
  }
}

// A repo whose owner/name CONTAINS the tool slug is a clone, fork, take-home task,
// or a coincidental substring collision (geoLAKE, protoLAKE, odetoLAKEhinde) — never
// third-party adoption. Real adoption references the tool only inside file contents.
function isNameCollision(fullName: string, slug: string): boolean {
  return slug.length >= 4 && fullName.toLowerCase().includes(slug);
}

export async function resolveUsage(
  owner: string,
  repo: string,
  displayName: string,
  category: RepoCategory,
  readme: string | null,
  pat?: string,
): Promise<ReadUsage> {
  const profile = profileFor(category);
  const empty: ReadUsage = { available: false, profile, sampled: 0, resolved: 0, companies: [] };

  const token = pat ?? process.env.GITHUB_PAT;
  if (!token) return empty;

  // Derive the precise signature (image ref / package name). No signature → no
  // search; we never fall back to the noisy bare-name query.
  const signatures = deriveUsageSignatures(readme, owner, repo, displayName, profile);
  if (signatures.length === 0) return empty;

  // 1. Code search — the single best signature, scoped to the proof files,
  //    parallel, within the 10/min budget (≤5 requests).
  const term = signatures[0];
  const scopes = profile === "run" ? RUN_SCOPES : IMPORT_SCOPES;
  const queries = scopes.map((s) => `${term} ${s}`);
  const results = await Promise.allSettled(queries.map((q) => searchCode(q, token)));
  const items = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));

  // 2. Deterministic gate: dedupe repos, drop forks, the tool's own org, and any
  // repo whose name embeds the tool slug (clones / tasks / substring collisions).
  const ownerLc = owner.toLowerCase();
  const slug = displayName.toLowerCase().replace(/[^a-z0-9]/g, "");
  const repos = new Map<string, { fullName: string; ownerLogin: string }>();
  for (const it of items) {
    const r = it.repository;
    if (!r?.full_name || r.fork) continue;
    const ol = r.owner?.login;
    if (!ol || ol.toLowerCase() === ownerLc) continue; // exclude the tool's own org
    if (isNameCollision(r.full_name, slug)) continue;  // clones / tasks / geoLAKE-style collisions
    const key = r.full_name.toLowerCase();
    if (!repos.has(key)) repos.set(key, { fullName: r.full_name, ownerLogin: ol });
  }
  if (repos.size === 0) return { ...empty, available: true };

  // 3. Group surviving repos by owner; resolve the top owners to companies.
  const byOwner = new Map<string, { login: string; repos: string[] }>();
  for (const r of repos.values()) {
    const k = r.ownerLogin.toLowerCase();
    const g = byOwner.get(k) ?? { login: r.ownerLogin, repos: [] };
    g.repos.push(r.fullName);
    byOwner.set(k, g);
  }
  const owners = [...byOwner.values()]
    .sort((a, b) => b.repos.length - a.repos.length)
    .slice(0, MAX_OWNERS);

  const resolvedOwners = await Promise.allSettled(
    owners.map((o) => resolveOwner(o.login, o.repos.length, o.repos[0], token)),
  );

  // 4. Aggregate by canonical company id (so variants of one company collapse,
  // and the id matches the stargazer id for cross-relation).
  const ownerId = companyId(owner);
  const agg = new Map<string, ReadUsageCompany>();
  let resolved = 0;
  for (const r of resolvedOwners) {
    const c = r.status === "fulfilled" ? r.value : null;
    if (!c) continue;
    const id = companyId(c.name);
    if (id === ownerId) continue; // safety: the tool's own org by id
    resolved += c.references;
    const cur = agg.get(id);
    if (cur) {
      cur.references += c.references;
      if (!cur.sampleRepo) cur.sampleRepo = c.sampleRepo;
    } else {
      agg.set(id, { ...c });
    }
  }

  const companies = [...agg.values()].sort(
    (a, b) => b.references - a.references || a.name.localeCompare(b.name),
  );

  return { available: true, profile, sampled: repos.size, resolved, companies };
}

// Cross-relate usage companies against stargazer companies by canonical id.
// Returns the names of companies present in BOTH — the premium "stars you AND
// runs you" signal. Deterministic; empty array is a valid, honest result.
export function crossRelate(usage: ReadUsageCompany[], stargazers: ReadCompany[]): string[] {
  const starIds = new Set(stargazers.map((c) => companyId(c.name)));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const u of usage) {
    const id = companyId(u.name);
    if (starIds.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(u.name);
    }
  }
  return out;
}
