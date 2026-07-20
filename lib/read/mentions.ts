// Gather raw mentions for the read — "what's being said" (spec §3 category +
// competitor intent). Hacker News rides the free Algolia API; Reddit + general
// web go through Serper (the Reddit OAuth client is unimplemented), so this stage
// is real wherever a Serper key exists and degrades to empty otherwise — never a
// fabricated mention. Raw text is returned here; synthesis.ts paraphrases it
// (never verbatim) and tags sentiment.

import { fetchHackerNewsData } from "@/lib/hackernews";
import { serperSearch } from "@/lib/providers/serper";
import { stripHtml } from "@/lib/signal/util";

export interface RawMention {
  source: string;   // "Hacker News" | "Reddit" | "Search"
  url: string;
  text: string;     // raw title / snippet — paraphrased downstream, never shown verbatim
  date: string;     // ISO-8601 or "" when the source gives none
}

// Hacker News — free, no key. Top stories by points + a few substantive comments.
export async function gatherHackerNews(toolName: string, keywords: string[]): Promise<RawMention[]> {
  try {
    const hn = await fetchHackerNewsData(toolName, keywords);
    const stories: RawMention[] = hn.stories
      .filter((s) => s.title)
      .sort((a, b) => b.points - a.points)
      .slice(0, 5)
      .map((s) => ({ source: "Hacker News", url: s.storyUrl, text: s.title, date: s.createdAt }));

    const comments: RawMention[] = hn.comments
      .map((c) => ({ ...c, clean: stripHtml(c.text ?? "") }))
      .filter((c) => c.clean.length > 60)
      .slice(0, 3)
      .map((c) => ({
        source: "Hacker News",
        url: `https://news.ycombinator.com/item?id=${c.objectID}`,
        text: c.clean,
        date: c.createdAt,
      }));

    return [...stories, ...comments];
  } catch {
    return [];
  }
}

// Reddit + general web via Serper. Returns the two streams separately so the
// scan can tick a "Searching Reddit" line distinct from the web search.
// `context` (language + topics) disambiguates short/common repo names — without
// it, a name like "ky" matches "Kentucky" and pulls in irrelevant results.
export async function gatherViaSerper(
  toolName: string,
  context: string,
  serperKey: string | undefined,
): Promise<{ reddit: RawMention[]; web: RawMention[] }> {
  if (!serperKey) return { reddit: [], web: [] };

  const ctx = context.trim();
  const [reddit, web] = await Promise.all([
    serperOrganic(`site:reddit.com "${toolName}"${ctx ? ` ${ctx}` : ""}`, serperKey),
    serperOrganic(`"${toolName}"${ctx ? ` ${ctx}` : ""} alternative OR vs OR review`, serperKey),
  ]);

  return {
    reddit: reddit.slice(0, 5).map((r) => ({ source: "Reddit", url: r.link, text: r.snippet || r.title, date: r.date ?? "" })),
    web: web.slice(0, 5).map((r) => ({ source: "Search", url: r.link, text: r.snippet || r.title, date: r.date ?? "" })),
  };
}

async function serperOrganic(query: string, key: string) {
  try {
    const res = await serperSearch(query, key, { num: 8 });
    return res.organic ?? [];
  } catch {
    return [];
  }
}
