// Serper.dev search client — full ~20-query report suite
// Wraps providers/serper.ts with report-level query building and scoring.

import { withCache, cacheKey, TTL } from "./cache";
import { serperSearch, findToolRank } from "./providers/serper";
import type { SearchVisibilityData, SerperQuery, BlogsData } from "./types";

// ─── Query builders (spec § 4.8) ─────────────────────────────────────────────

export function buildSearchQueries(
  toolName: string,
  keywords: string[],
  category: string,
  problemStatement: string
): { query: string; category: SerperQuery["category"] }[] {
  const qs: { query: string; category: SerperQuery["category"] }[] = [];
  const q = (s: string, cat: SerperQuery["category"]) => qs.push({ query: s, category: cat });

  // A. Direct mention (4)
  q(`"${toolName}"`, "direct");
  q(`"${toolName}" tutorial OR guide OR "getting started"`, "direct");
  q(`"${toolName}" review OR comparison`, "direct");
  q(`"${toolName}" alternative OR "migrate from"`, "direct");

  // B. Platform-specific (6)
  q(`site:medium.com "${toolName}"`, "platform");
  q(`site:substack.com "${toolName}"`, "platform");
  q(`site:hashnode.dev "${toolName}"`, "platform");
  q(`site:kaggle.com "${toolName}"`, "platform");
  q(`site:freecodecamp.org "${toolName}"`, "platform");
  q(`site:reddit.com "${toolName}"`, "platform");

  // C. Category/intent (4)
  q(`best ${category} tools 2026`, "category-intent");
  q(`top ${category} open source`, "category-intent");
  q(`${problemStatement} solution`, "category-intent");
  q(`"${toolName}" vs`, "category-intent");

  // D. Integration (3)
  q(`"${toolName}" Docker OR Kubernetes`, "integration");
  const kw1 = keywords[0];
  if (kw1 && kw1 !== toolName.toLowerCase()) {
    q(`"${toolName}" ${kw1}`, "integration");
  }
  q(`"${toolName}" integration OR plugin OR extension`, "integration");

  // E. Community discovery (3)
  q(`"${toolName}" discord OR slack community`, "community");
  q(`site:discord.com "${toolName}"`, "community");
  q(`"${toolName}" forum OR community OR discuss`, "community");

  return qs;
}

// ─── Full search visibility scan ─────────────────────────────────────────────

export async function fetchSearchVisibility(
  toolName: string,
  keywords: string[],
  category: string,
  problemStatement: string,
  apiKey: string
): Promise<SearchVisibilityData> {
  const key = cacheKey("serper-sv", toolName);
  return withCache(key, TTL.SERPER, async () => {
    const queryDefs = buildSearchQueries(toolName, keywords, category, problemStatement);
    const results: SerperQuery[] = [];

    // Run queries sequentially to respect rate limits (Serper is quota-based)
    for (const def of queryDefs) {
      try {
        const raw = await serperSearch(def.query, apiKey, { num: 10 });
        const toolRank = findToolRank(raw.organic, toolName);
        results.push({
          query:    def.query,
          category: def.category,
          results:  raw.organic.map((r) => ({
            position:      r.position,
            title:         r.title,
            link:          r.link,
            snippet:       r.snippet,
            date:          r.date,
            displayedLink: r.displayedLink,
          })),
          toolRank,
        });
      } catch {
        results.push({ query: def.query, category: def.category, results: [], toolRank: null });
      }
    }

    // Compute derived metrics
    const primaryQuery = results.find((r) => r.query === `"${toolName}"`);
    const primaryKeywordRank = primaryQuery?.toolRank ?? null;

    const rankedQueries = results.filter((r) => r.toolRank !== null);
    const avgSecondaryKeywordRank = rankedQueries.length > 1
      ? rankedQueries.slice(1).reduce((s, r) => s + (r.toolRank ?? 0), 0) / (rankedQueries.length - 1)
      : null;

    const bestOfResults = results.filter((r) => r.category === "category-intent" && r.toolRank !== null);
    const appearsInBestOfLists = bestOfResults.length > 0;

    const vsResult = results.find((r) => r.query.includes("vs"));
    const appearsInVsComparisons = (vsResult?.toolRank ?? null) !== null;

    const tutorialResult = results.find((r) => r.query.includes("tutorial"));
    const hasHowToContent = (tutorialResult?.toolRank ?? null) !== null;

    const altResult = results.find((r) => r.query.includes("alternative"));
    const appearsAsAlternative = (altResult?.toolRank ?? null) !== null;

    const intResult = results.find((r) => r.category === "integration" && r.toolRank !== null);
    const integrationPresence = !!intResult;

    return {
      queries: results,
      derived: {
        primaryKeywordRank,
        avgSecondaryKeywordRank,
        appearsInBestOfLists,
        bestOfListCount: bestOfResults.length,
        appearsInVsComparisons,
        hasHowToContent,
        appearsAsAlternative,
        integrationPresence,
      },
      enabled: true,
    };
  });
}

// ─── Blog platform searches ───────────────────────────────────────────────────

export async function fetchBlogData(toolName: string, apiKey: string): Promise<BlogsData> {
  const key = cacheKey("serper-blogs", toolName);
  return withCache(key, TTL.SERPER, async () => {
    const platforms: Array<[keyof BlogsData["byPlatform"], string]> = [
      ["medium",       `site:medium.com "${toolName}"`],
      ["substack",     `site:substack.com "${toolName}"`],
      ["hashnode",     `site:hashnode.dev "${toolName}"`],
      ["freecodecamp", `site:freecodecamp.org "${toolName}"`],
      ["kaggle",       `site:kaggle.com "${toolName}"`],
    ];

    const byPlatform: BlogsData["byPlatform"] = {
      medium: [], substack: [], hashnode: [], freecodecamp: [], kaggle: [],
    };

    await Promise.allSettled(
      platforms.map(async ([platform, query]) => {
        const raw = await serperSearch(query, apiKey, { num: 10 });
        byPlatform[platform] = raw.organic.map((r) => ({
          title:   r.title,
          url:     r.link,
          source:  platform,
          snippet: r.snippet,
          date:    r.date,
          position: r.position,
        }));
      })
    );

    const totalByPlatform: Record<string, number> = {};
    let totalFresh = 0;
    let totalAll   = 0;
    const cutoff90 = new Date(Date.now() - 90 * 86_400_000);

    for (const [k, articles] of Object.entries(byPlatform)) {
      totalByPlatform[k] = articles.length;
      totalAll += articles.length;
      totalFresh += articles.filter((a) => a.date && new Date(a.date) > cutoff90).length;
    }

    const activePlatforms = Object.values(totalByPlatform).filter((c) => c > 0).length;
    const diversity = Object.keys(totalByPlatform).length > 0
      ? activePlatforms / Object.keys(totalByPlatform).length
      : 0;

    return {
      byPlatform,
      derived: {
        totalByPlatform,
        freshContentPct: totalAll > 0 ? Math.round((totalFresh / totalAll) * 100) : 0,
        contentDiversityScore: diversity,
      },
    };
  });
}
