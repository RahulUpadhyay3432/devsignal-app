// Search provider routing table
// Maps use-cases to the right provider.
//
// Provider selection rationale:
//   Serper  → Google SERP: keyword rank tracking, "best of" lists, platform content search
//   Brave   → Privacy-first cross-check: alternative SERP when Serper quota exhausted
//   Tavily  → Agentic Q&A: specific questions needing synthesized answers (Pass 3)
//   Exa     → Content discovery: semantic search for similar tools / competitor research
//   Jina    → Website reading: docs quality, pricing page, competitor site deep-read
//
// All providers degrade gracefully: if key is missing, return empty data.

export { serperSearch, findToolRank } from "./serper";
export { braveSearch } from "./brave";
export { tavilySearch, askTavily } from "./tavily";
export { exaSearch, findSimilarTools, findRecentContent } from "./exa";
export { readUrl, assessWebsite } from "./jina";
export type { SerperResult, SerperResponse } from "./serper";
export type { BraveWebResult, BraveSearchResponse } from "./brave";
export type { TavilySearchResponse, TavilyResult } from "./tavily";
export type { ExaResult, ExaSearchResponse } from "./exa";
export type { JinaReaderResult, WebsiteAssessment } from "./jina";

/** Resolve which provider to use for a given task, given available keys */
export function resolveSearchProvider(
  task: "serp" | "qa" | "content-discovery" | "website-read" | "cross-check",
  keys: {
    serper?: string;
    brave?: string;
    tavily?: string;
    exa?: string;
    jina?: string;
  }
): { provider: string; available: boolean } {
  const routing: Record<string, { provider: string; key: string | undefined }> = {
    serp:              { provider: "serper", key: keys.serper },
    qa:                { provider: "tavily", key: keys.tavily },
    "content-discovery": { provider: "exa",  key: keys.exa },
    "website-read":    { provider: "jina",   key: keys.jina ?? "public" },
    "cross-check":     { provider: "brave",  key: keys.brave },
  };

  const entry = routing[task];
  if (!entry) return { provider: "none", available: false };

  // Jina has a free unauthenticated tier (rate-limited)
  if (task === "website-read") return { provider: "jina", available: true };

  return { provider: entry.provider, available: !!entry.key };
}
