// Signal source: Hacker News "Ask HN: Who is hiring?"
// Each top-level comment in the monthly thread is a company hiring — a real,
// public buying signal. We pull the latest thread, parse each posting into an
// account, and gate by ICP keyword relevance. No API key required.
//
// Pluggable: implements SignalSource. new sources slot in the same way.

import { fetchWithRetry } from "@/lib/fetch-retry";
import { withCache, cacheKey, TTL } from "@/lib/cache";
import type { ICP, DiscoveredAccount, SignalSource, SignalFamily } from "../types";
import { companyId, stripHtml, firstUrl, matchKeywords, summarize, cleanCompanyName } from "../util";

const HN = "https://hn.algolia.com/api/v1";

interface AlgoliaHit { objectID: string; title?: string; created_at?: string }
interface HNItem { id: number; text?: string; author?: string; created_at?: string; children?: HNItem[] }

// The monthly thread is posted by the `whoishiring` account, titled
// "Ask HN: Who is hiring? (Month Year)".
async function latestThread(): Promise<{ id: string; title: string } | null> {
  const params = new URLSearchParams({ tags: "story,author_whoishiring", hitsPerPage: "15" });
  const res = await fetchWithRetry(`${HN}/search_by_date?${params}`);
  if (!res.ok) return null;
  const data = await res.json();
  const hit = (data.hits as AlgoliaHit[] | undefined ?? []).find((h) => /who.{0,4}hiring/i.test(h.title ?? ""));
  return hit ? { id: hit.objectID, title: hit.title ?? "Who is hiring?" } : null;
}

async function threadComments(id: string): Promise<HNItem[]> {
  const res = await fetchWithRetry(`${HN}/items/${id}`);
  if (!res.ok) return [];
  const data = (await res.json()) as HNItem;
  return (data.children ?? []).filter((c) => c && c.text && c.author);
}

// Company name + role from a posting's first line. HN convention is loose but
// usually "Company | Role | Location | Remote | ...".
function parseHeader(text: string): { name: string; role?: string } {
  const firstLine = text.split("\n")[0].trim();
  const parts = firstLine.split(/\s*[|–—•·:]\s*/).map((s) => s.trim()).filter(Boolean);
  const rawName = parts[0] ?? firstLine;
  const name = cleanCompanyName(rawName);
  const role = parts.slice(1).find((p) => /engineer|developer|scientist|designer|manager|lead|founder|devrel|sre|ops|architect|head|director|pm|product/i.test(p));
  return { name, role };
}

export const hnHiringSource: SignalSource = {
  id: "hn-hiring",
  label: "Hacker News — Who is hiring",

  async discover(icp: ICP) {
    const thread = await withCache(cacheKey("sig", "hnh", "thread"), TTL.HN, latestThread);
    if (!thread) {
      return { accounts: [], sourceLabel: "Hacker News — Who is hiring", sourceId: "none" };
    }

    const comments = await withCache(
      cacheKey("sig", "hnh", thread.id),
      TTL.JINA, // 4h — a hiring thread is stable within a session
      () => threadComments(thread.id),
    );

    const seen = new Set<string>();
    const accounts: DiscoveredAccount[] = [];

    for (const c of comments) {
      const text = stripHtml(c.text ?? "");
      if (text.length < 40) continue;

      const { name, role } = parseHeader(text);
      if (!name) continue;

      const matched = matchKeywords(text, icp.keywords);
      // Persona gate: a posting that hires the user's target role is relevant even
      // if it misses the category keywords. Match the role line first (stronger),
      // then the body. Keep keyword OR role as the gate so persona widens coverage.
      const roleMatched = icp.role?.length ? matchKeywords(`${role ?? ""} ${text}`, icp.role) : [];
      if (matched.length === 0 && roleMatched.length === 0) continue; // ICP relevance gate

      const id = companyId(name);
      if (seen.has(id)) continue;
      seen.add(id);

      const remote = /\bremote\b/i.test(text);
      const senior = /\b(senior|staff|lead|principal|head of|director|vp|architect)\b/i.test(text);

      const families: SignalFamily[] = ["hiring"];
      const signals = ["hiring"];
      if (matched.length) { families.push("keyword"); signals.push(...matched.map((k) => `kw:${k.toLowerCase()}`)); }
      if (roleMatched.length) { families.push("role"); signals.push(...roleMatched.map((r) => `role:${r.toLowerCase()}`)); }
      if (remote) { signals.push("remote"); families.push("remote"); }
      if (senior) { signals.push("senior-role"); families.push("senior"); }

      const url = firstUrl(c.text ?? "");
      accounts.push({
        id, name, role, remote, url,
        source: "hn-hiring",
        tier: "new",
        evidence: [{
          source: "hn-hiring",
          kind: "hiring",
          label: "hiring",
          detail: role ?? "Hiring",
          url,
          postingId: String(c.id),
          matchedKeywords: matched,
          at: c.created_at,
        }],
        postingId: String(c.id),
        summary: summarize(text, role),
        text,
        signals,
        families,
        matchedKeywords: matched,
      });

      if (accounts.length >= 40) break;
    }

    const month = thread.title.match(/\(([^)]+)\)/)?.[1];
    return {
      accounts,
      sourceLabel: `Hacker News — Who is hiring${month ? ` (${month})` : ""}`,
      sourceId: thread.id,
    };
  },
};
