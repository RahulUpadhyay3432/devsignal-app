import { fetchWithRetry } from "../fetch-retry";
// Serper.dev — Google SERP data provider
// Best for: keyword rank tracking, "best of" list detection, platform content search
// Free tier: 2,500 searches/month
// Endpoint: https://google.serper.dev/search

export interface SerperResult {
  position: number;
  title: string;
  link: string;
  snippet: string;
  date: string | null;
  displayedLink: string;
  sitelinks?: { title: string; link: string }[];
}

export interface SerperResponse {
  searchParameters: { q: string; num: number };
  organic: SerperResult[];
  answerBox?: { answer: string; snippet: string };
  peopleAlsoAsk?: { question: string; snippet: string; link: string }[];
  relatedSearches?: { query: string }[];
}

export async function serperSearch(
  query: string,
  apiKey: string,
  opts: { num?: number; gl?: string; hl?: string; tbs?: string } = {}
): Promise<SerperResponse> {
  const res = await fetchWithRetry("https://google.serper.dev/search", {
    method: "POST",
    headers: {
      "X-API-KEY": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      q: query,
      num: opts.num ?? 10,
      gl: opts.gl ?? "us",
      hl: opts.hl ?? "en",
      // Optional recency filter (Google "tbs", e.g. "qdr:y" = past year). Used by the
      // signal detector so a years-old article is filtered at the source, not post-hoc.
      ...(opts.tbs ? { tbs: opts.tbs } : {}),
    }),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => "");
    throw new Error(`Serper ${res.status}: ${err.slice(0, 120)}`);
  }

  return res.json();
}

/** Find which position the tool appears at in results (null = not found) */
export function findToolRank(results: SerperResult[], toolName: string): number | null {
  const name = toolName.toLowerCase();
  for (const r of results) {
    const text = `${r.title} ${r.snippet} ${r.link}`.toLowerCase();
    if (text.includes(name)) return r.position;
  }
  return null;
}
