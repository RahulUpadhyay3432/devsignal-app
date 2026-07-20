import { fetchWithRetry } from "../fetch-retry";
// Tavily — agentic search with AI-synthesized answers
// Best for: targeted Q&A investigations in the agentic pass (Pass 3)
//   "What are the main complaints about kafka on Reddit?"
//   "Who are the top 5 competitors to kafka in the CDC space?"
// Free tier: 1,000 API credits/month
// Endpoint: https://api.tavily.com

export interface TavilyResult {
  title: string;
  url: string;
  content: string;         // snippet of the page
  raw_content?: string;    // full page content (if include_raw_content=true)
  score: number;           // relevance score 0-1
  published_date?: string;
}

export interface TavilySearchResponse {
  query: string;
  answer: string;          // Tavily's synthesized answer — the main value
  results: TavilyResult[];
  response_time: number;
}

export interface TavilySearchOptions {
  searchDepth?: "basic" | "advanced";
  includeAnswer?: boolean;
  includeRawContent?: boolean;
  maxResults?: number;
  includeDomains?: string[];
  excludeDomains?: string[];
  topic?: "general" | "news";
}

export async function tavilySearch(
  query: string,
  apiKey: string,
  opts: TavilySearchOptions = {}
): Promise<TavilySearchResponse> {
  const res = await fetchWithRetry("https://api.tavily.com/search", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      search_depth: opts.searchDepth ?? "advanced",
      include_answer: opts.includeAnswer !== false, // true by default
      include_raw_content: opts.includeRawContent ?? false,
      max_results: opts.maxResults ?? 5,
      include_domains: opts.includeDomains,
      exclude_domains: opts.excludeDomains,
      topic: opts.topic ?? "general",
    }),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => "");
    throw new Error(`Tavily ${res.status}: ${err.slice(0, 120)}`);
  }

  return res.json();
}

/**
 * Quick Q&A helper: ask a specific question about a tool and get back
 * Tavily's synthesized answer + top sources.
 */
export async function askTavily(
  question: string,
  apiKey: string,
  context?: { includeDomains?: string[]; excludeDomains?: string[] }
): Promise<{ answer: string; sources: Array<{ url: string; snippet: string }> }> {
  const result = await tavilySearch(question, apiKey, {
    searchDepth: "advanced",
    includeAnswer: true,
    maxResults: 5,
    includeDomains: context?.includeDomains,
    excludeDomains: context?.excludeDomains,
  });

  return {
    answer: result.answer,
    sources: result.results.map((r) => ({ url: r.url, snippet: r.content })),
  };
}
