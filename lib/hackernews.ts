// Hacker News Algolia API client
// Endpoint: https://hn.algolia.com/api/v1  — no auth, no strict rate limits
// Module: Community Signals

import { withCache, cacheKey, TTL } from "./cache";
import type { HackerNewsData, HackerNewsStory, HackerNewsComment } from "./types";
import { fetchWithRetry } from "./fetch-retry";

const HN = "https://hn.algolia.com/api/v1";

interface HNHit {
  objectID: string;
  title?: string;
  url?: string;
  author: string;
  points?: number;
  num_comments?: number;
  created_at: string;
  story_url?: string;
  story_id?: string;
  comment_text?: string;
}

async function searchHN(params: URLSearchParams): Promise<HNHit[]> {
  const res = await fetchWithRetry(`${HN}/search_by_date?${params}`);
  if (!res.ok) return [];
  const data = await res.json();
  return (data.hits ?? []) as HNHit[];
}

async function fetchStoriesByQuery(query: string, daysBack?: number): Promise<HackerNewsStory[]> {
  const params = new URLSearchParams({
    query,
    tags: "story",
    hitsPerPage: "50",
  });
  if (daysBack) {
    const cutoff = Math.floor((Date.now() - daysBack * 86_400_000) / 1000);
    params.set("numericFilters", `created_at_i>${cutoff}`);
  }
  const hits = await searchHN(params);
  return hits.map((h) => ({
    objectID: h.objectID,
    title: h.title ?? "",
    url: h.url ?? null,
    author: h.author,
    points: h.points ?? 0,
    numComments: h.num_comments ?? 0,
    createdAt: h.created_at,
    storyUrl: `https://news.ycombinator.com/item?id=${h.objectID}`,
  }));
}

async function fetchCommentsByQuery(query: string, limit = 100): Promise<HackerNewsComment[]> {
  const params = new URLSearchParams({
    query,
    tags: "comment",
    hitsPerPage: String(limit),
  });
  const hits = await searchHN(params);
  return hits.map((h) => ({
    objectID: h.objectID,
    author: h.author,
    text: h.comment_text ?? "",
    createdAt: h.created_at,
    storyId: h.story_id ?? "",
  }));
}

export async function fetchHackerNewsData(
  toolName: string,
  keywords: string[] = []
): Promise<HackerNewsData> {
  const key = cacheKey("hn", toolName, keywords.join(","));
  return withCache(key, TTL.HN, async () => {
    const NOW_90D = 90;

    // Run all searches in parallel
    const [storiesAll, stories90d, comments, ...keywordStories] = await Promise.all([
      fetchStoriesByQuery(toolName),
      fetchStoriesByQuery(toolName, NOW_90D),
      fetchCommentsByQuery(toolName, 100),
      ...keywords.slice(0, 3).map((kw) =>
        fetchStoriesByQuery(kw, NOW_90D)
      ),
    ]);

    // Deduplicate by objectID
    const allStoriesMap = new Map<string, HackerNewsStory>();
    [...storiesAll, ...stories90d, ...keywordStories.flat()].forEach((s) => {
      allStoriesMap.set(s.objectID, s);
    });
    const allStories = Array.from(allStoriesMap.values());

    const avgPoints = allStories.length
      ? allStories.reduce((s, st) => s + st.points, 0) / allStories.length
      : 0;

    return {
      stories: allStories,
      comments,
      sentiment: null, // populated by LLM in orchestrator
      recentStoryCount: stories90d.length,
      avgPoints: Math.round(avgPoints),
    };
  });
}
