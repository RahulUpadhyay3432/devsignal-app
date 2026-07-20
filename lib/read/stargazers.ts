// Stargazer → company resolution (the one genuinely new capability of the read).
//
// The REST /stargazers endpoint only carries `starred_at` (see
// fetchStargazerTimestamps), so we use the GraphQL API, which returns each
// stargazer's `company` field directly — 100 per page, ordered MOST RECENT
// FIRST. Recent interest is the GTM-relevant signal, and it keeps "who's behind
// your stars" an honest current read. We resolve the `company` string to a clean,
// sellable name (people / schools / freelancers → dropped) and dedup variants of
// the same company. GraphQL requires a token; without one we degrade to empty.

import { fetchWithRetry } from "@/lib/fetch-retry";
import { resolveCompanyName, companyId, isAcademicOrInstitution, looksLikeJunkCompany } from "@/lib/signal/util";
import type { ReadCompany } from "./types";

const GQL = "https://api.github.com/graphql";

export interface StargazerResolution {
  resolved: number;      // sampled stargazers that resolved to a real company
  sampled: number;       // total stargazers inspected (most-recent-first)
  companies: ReadCompany[];
  starsLast30d: number;  // recent velocity, counted from starredAt within the sample
  available: boolean;    // false when no GitHub token (GraphQL needs auth)
}

interface StarEdge {
  starredAt?: string;
  node?: { login?: string; company?: string | null };
}

export async function resolveStargazerCompanies(
  owner: string,
  repo: string,
  pat?: string,
  maxPages = 5, // 500 most-recent stargazers — enough signal, within rate limits
): Promise<StargazerResolution> {
  const token = pat ?? process.env.GITHUB_PAT;
  if (!token) return { resolved: 0, sampled: 0, companies: [], starsLast30d: 0, available: false };

  const query = `
    query($owner:String!,$repo:String!,$cursor:String){
      repository(owner:$owner,name:$repo){
        stargazers(first:100, after:$cursor, orderBy:{field:STARRED_AT, direction:DESC}){
          edges { starredAt node { login company } }
          pageInfo { hasNextPage endCursor }
        }
      }
    }`;

  const agg = new Map<string, { name: string; count: number }>();
  let sampled = 0;
  let resolved = 0;
  let starsLast30d = 0;
  const cutoff = Date.now() - 30 * 86_400_000;
  let cursor: string | null = null;
  // The repo's own org isn't a prospect — exclude its employees from the companies.
  const ownerId = companyId(owner);

  for (let page = 0; page < maxPages; page++) {
    let json: { data?: { repository?: { stargazers?: { edges?: StarEdge[]; pageInfo?: { hasNextPage?: boolean; endCursor?: string } } } } };
    try {
      const res = await fetchWithRetry(GQL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "User-Agent": "DevSignal/1.0",
        },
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
      sampled++;
      if (e.starredAt && Date.parse(e.starredAt) >= cutoff) starsLast30d++;
      const co = resolveCompanyName(e.node?.company ?? "");
      // Deterministic backstop so the read band is junk-free even when the best-effort
      // LLM verify does not run: drop academic institutions (incl. CJK / non-English)
      // and junk (URLs, handles, sentences) rather than show them as "companies".
      if (co && !isAcademicOrInstitution(co) && !looksLikeJunkCompany(co)) {
        resolved++;                       // coverage counts any resolved company
        const id = companyId(co);
        if (id === ownerId) continue;     // the repo's own org — not a prospect
        const cur = agg.get(id);
        if (cur) cur.count++;
        else agg.set(id, { name: co, count: 1 });
      }
    }

    if (!conn?.pageInfo?.hasNextPage) break;
    cursor = conn.pageInfo.endCursor ?? null;
  }

  // Rank: employee count dominates (multi-employee = a strong signal and almost
  // always a real company); a quality score breaks ties so recognizable names
  // surface above lone lowercase handles.
  const companies: ReadCompany[] = [...agg.values()]
    .sort((a, b) => rankScore(b) - rankScore(a) || a.name.localeCompare(b.name))
    .map((c) => ({ name: c.name, count: c.count }));

  return { resolved, sampled, companies, starsLast30d, available: true };
}

function rankScore(c: { name: string; count: number }): number {
  return c.count * 10 + nameQuality(c.name);
}

// A data/tech-relevant token in the name is a strong hint the star is a real,
// in-market company (a data platform / analytics / AI / labs / systems shop) rather
// than a lone handle or an off-ICP small business (recruiting, legal, events, media).
// Used only as a WITHIN-star-count tie-break, so higher star counts always win first.
const RELEVANT_TOKEN = /\b(data|analytics|ai|ml|labs?|systems?|technolog(?:y|ies)|software|cloud|digital|intelligence|insights?|platform|tech|compute|warehouse|infra)\b/i;

// A rough "looks like a real, relevant company" score for tie-breaking: multi-word
// and capitalized names beat bare lowercase handles, and a data/tech-relevant name
// surfaces above generic small businesses so the "who's behind your stars" list
// leads with likely buyers, not noise. Kept below the per-count weight (10) so a
// higher star count still ranks first.
function nameQuality(name: string): number {
  let s = /\s/.test(name) ? 2 : /^[A-Z]/.test(name) ? 1 : 0;  // "Acme Corp" / "Stripe" / "johndoe"
  if (RELEVANT_TOKEN.test(name)) s += 6;
  return s;
}
