import { fetchWithRetry } from "../fetch-retry";
// Jina Reader — extract clean markdown content from any URL
// Best for: website assessment (reading tool docs, pricing pages, competitor sites),
//           deep content extraction for the agentic pass
// Free tier: 1M tokens/month (Reader API)
// Endpoint: https://r.jina.ai/{url}
//
// Also provides embeddings and reranking (for v2).

export interface JinaReaderResult {
  url: string;
  title: string;
  content: string;        // Clean markdown content
  description?: string;
  screenshotUrl?: string;
  usage?: { tokens: number };
}

/**
 * Fetch clean markdown content from any URL using Jina Reader.
 * Returns null on error (non-fatal — website analysis is optional).
 */
export async function readUrl(
  url: string,
  apiKey?: string,
  opts: {
    noCache?: boolean;
    targetSelector?: string;    // CSS selector to focus on
    waitForSelector?: string;   // Wait for element before scraping
  } = {}
): Promise<JinaReaderResult | null> {
  const endpoint = `https://r.jina.ai/${url}`;
  const headers: Record<string, string> = {
    "Accept": "application/json",
  };

  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
  if (opts.noCache) headers["X-No-Cache"] = "true";
  if (opts.targetSelector) headers["X-Target-Selector"] = opts.targetSelector;
  if (opts.waitForSelector) headers["X-Wait-For-Selector"] = opts.waitForSelector;

  try {
    const res = await fetchWithRetry(endpoint, { headers });
    if (!res.ok) return null;

    const data = await res.json();
    return {
      url,
      title: data.data?.title ?? "",
      content: data.data?.content ?? "",
      description: data.data?.description,
      screenshotUrl: data.data?.screenshotUrl,
      usage: data.data?.usage,
    };
  } catch {
    return null;
  }
}

/**
 * Assess a website for GTM signals — focus on docs quality, pricing clarity,
 * community links, integration pages.
 * Returns a structured summary for the scoring engine.
 */
export async function assessWebsite(
  websiteUrl: string,
  toolName: string,
  apiKey?: string
): Promise<WebsiteAssessment> {
  const result = await readUrl(websiteUrl, apiKey);

  if (!result || !result.content) {
    return {
      url: websiteUrl,
      accessible: false,
      hasDocumentation: false,
      hasPricing: false,
      hasCommunityLinks: false,
      hasQuickStart: false,
      hasComparisons: false,
      contentLength: 0,
      extractedLinks: [],
    };
  }

  const content = result.content.toLowerCase();
  const title = result.title.toLowerCase();
  const combined = `${title} ${content}`;

  // Detect key GTM signals from the website content
  const hasDocumentation = /\b(docs?|documentation|api reference|guide|tutorial|getting.started)\b/i.test(combined);
  const hasPricing = /\b(pricing|price|plan|tier|free|enterprise|per.month|per.year)\b/i.test(combined);
  const hasCommunityLinks = /\b(discord|slack|community|forum|discuss|github|twitter|twitter)\b/i.test(combined);
  const hasQuickStart = /\b(quick.start|quickstart|getting.started|5.minute|install|npm install|pip install)\b/i.test(combined);
  const hasComparisons = new RegExp(`\\b(vs|versus|compare|alternative|${toolName}.?vs|vs.?${toolName.toLowerCase()})\\b`, "i").test(combined);

  // Extract outbound links (rough extraction from markdown)
  const linkMatches = result.content.matchAll(/\[([^\]]+)\]\(https?:\/\/([^\)]+)\)/g);
  const extractedLinks: string[] = [];
  for (const match of linkMatches) {
    const domain = match[2]?.split("/")[0] ?? "";
    if (domain && !extractedLinks.includes(domain) && extractedLinks.length < 20) {
      extractedLinks.push(domain);
    }
  }

  return {
    url: websiteUrl,
    accessible: true,
    title: result.title,
    description: result.description,
    hasDocumentation,
    hasPricing,
    hasCommunityLinks,
    hasQuickStart,
    hasComparisons,
    contentLength: result.content.length,
    extractedLinks,
    rawContent: result.content.slice(0, 3000), // For LLM analysis
  };
}

export interface WebsiteAssessment {
  url: string;
  accessible: boolean;
  title?: string;
  description?: string;
  hasDocumentation: boolean;
  hasPricing: boolean;
  hasCommunityLinks: boolean;
  hasQuickStart: boolean;
  hasComparisons: boolean;
  contentLength: number;
  extractedLinks: string[];
  rawContent?: string; // First 3000 chars for LLM
}
