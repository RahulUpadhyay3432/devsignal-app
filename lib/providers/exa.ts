import { fetchWithRetry } from "../fetch-retry";
// Exa — neural semantic search for content discovery
// Best for: finding similar tools, discovering competitor content,
//           finding high-quality technical articles about a topic
// Free tier: 1,000 searches/month
// Endpoint: https://api.exa.ai

export interface ExaResult {
  id: string;
  url: string;
  title: string;
  score: number;
  publishedDate?: string;
  author?: string;
  text?: string;           // page content (if text: true in request)
  highlights?: string[];   // extracted highlights
  summary?: string;        // auto-summary (if summary: true)
}

export interface ExaSearchResponse {
  results: ExaResult[];
  autopromptString?: string;  // Exa's improved version of the query
}

export type ExaCategory =
  | "company"
  | "research paper"
  | "news"
  | "github"
  | "tweet"
  | "movie"
  | "song"
  | "personal site"
  | "pdf";

export interface ExaSearchOptions {
  numResults?: number;
  includeDomains?: string[];
  excludeDomains?: string[];
  startPublishedDate?: string; // ISO 8601
  endPublishedDate?: string;
  useAutoprompt?: boolean;
  type?: "neural" | "keyword" | "auto";
  category?: ExaCategory;
  contents?: {
    text?: boolean | { maxCharacters?: number };
    highlights?: boolean | { numSentences?: number; highlightsPerUrl?: number };
    summary?: boolean | { query?: string };
  };
}

export async function exaSearch(
  query: string,
  apiKey: string,
  opts: ExaSearchOptions = {}
): Promise<ExaSearchResponse> {
  const res = await fetchWithRetry("https://api.exa.ai/search", {
    method: "POST",
    headers: {
      "accept": "application/json",
      "content-type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify({
      query,
      numResults: opts.numResults ?? 10,
      includeDomains: opts.includeDomains,
      excludeDomains: opts.excludeDomains,
      startPublishedDate: opts.startPublishedDate,
      endPublishedDate: opts.endPublishedDate,
      useAutoprompt: opts.useAutoprompt !== false,
      type: opts.type ?? "auto",
      category: opts.category,
      contents: opts.contents,
    }),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => "");
    throw new Error(`Exa ${res.status}: ${err.slice(0, 120)}`);
  }

  return res.json();
}

/**
 * Find similar tools/products to a given tool — competitor discovery.
 */
export async function findSimilarTools(
  toolName: string,
  toolUrl: string,
  apiKey: string
): Promise<ExaResult[]> {
  const res = await fetchWithRetry("https://api.exa.ai/findSimilar", {
    method: "POST",
    headers: {
      "accept": "application/json",
      "content-type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify({
      url: toolUrl,
      numResults: 8,
      excludeDomains: [new URL(toolUrl).hostname],
      contents: { summary: { query: `What is ${toolName} used for?` } },
    }),
  });

  if (!res.ok) return []; // non-fatal
  const data: ExaSearchResponse = await res.json();
  return data.results;
}

/**
 * Find recent articles/content about a topic.
 */
export async function findRecentContent(
  query: string,
  apiKey: string,
  daysBack = 90
): Promise<ExaResult[]> {
  const since = new Date(Date.now() - daysBack * 86_400_000).toISOString().slice(0, 10);
  const result = await exaSearch(query, apiKey, {
    numResults: 8,
    startPublishedDate: since,
    contents: { highlights: { numSentences: 2, highlightsPerUrl: 1 } },
  });
  return result.results;
}
