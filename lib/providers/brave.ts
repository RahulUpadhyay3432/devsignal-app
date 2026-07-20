import { fetchWithRetry } from "../fetch-retry";
// Brave Search — privacy-first web search
// Best for: cross-checking SERP data, discovering content Serper misses
// Free tier: 2,000 queries/month (Data for AI plan)
// Endpoint: https://api.search.brave.com/res/v1/web/search

export interface BraveWebResult {
  title: string;
  url: string;
  description: string;
  page_age?: string;
  age?: string;
  family_friendly: boolean;
  meta_url?: { scheme: string; netloc: string };
}

export interface BraveSearchResponse {
  query: { original: string; spellcheck_off: boolean };
  web?: {
    type: "search";
    results: BraveWebResult[];
    total_count?: number;
  };
}

export async function braveSearch(
  query: string,
  apiKey: string,
  opts: { count?: number; offset?: number; country?: string } = {}
): Promise<BraveSearchResponse> {
  const params = new URLSearchParams({
    q: query,
    count: String(opts.count ?? 10),
    offset: String(opts.offset ?? 0),
    country: opts.country ?? "US",
    search_lang: "en",
    result_filter: "web",
  });

  const res = await fetchWithRetry(`https://api.search.brave.com/res/v1/web/search?${params}`, {
    headers: {
      "Accept": "application/json",
      "Accept-Encoding": "gzip",
      "X-Subscription-Token": apiKey,
    },
  });

  if (!res.ok) {
    const err = await res.text().catch(() => "");
    throw new Error(`Brave Search ${res.status}: ${err.slice(0, 120)}`);
  }

  return res.json();
}
