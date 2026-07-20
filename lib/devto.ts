// Dev.to API client
// Public API, no auth required for read operations
// Module: Content Landscape + Community Signals

import { withCache, cacheKey, TTL } from "./cache";
import type { DevToData, DevToArticle } from "./types";
import { fetchWithRetry } from "./fetch-retry";

const DEVTO = "https://dev.to/api";

interface RawDevToArticle {
  id: number;
  title: string;
  url: string;
  positive_reactions_count: number;
  comments_count: number;
  published_at: string;
  reading_time_minutes: number;
  user: { name: string };
  tags: string[];
}

async function fetchArticlesByTag(tag: string, perPage = 30): Promise<DevToArticle[]> {
  try {
    const res = await fetchWithRetry(`${DEVTO}/articles?tag=${encodeURIComponent(tag)}&per_page=${perPage}`, {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return [];
    const items: RawDevToArticle[] = await res.json();
    return items.map((a) => ({
      id:                    a.id,
      title:                 a.title,
      url:                   a.url,
      positiveReactionsCount: a.positive_reactions_count,
      commentsCount:         a.comments_count,
      publishedAt:           a.published_at,
      readingTimeMinutes:    a.reading_time_minutes,
      authorName:            a.user.name,
      tags:                  a.tags,
    }));
  } catch { return []; }
}

export async function fetchDevToData(toolSlug: string, categoryTag?: string): Promise<DevToData> {
  const key = cacheKey("devto", toolSlug, categoryTag ?? "");
  return withCache(key, TTL.SO, async () => {
    const [byTool, byCategory] = await Promise.all([
      fetchArticlesByTag(toolSlug),
      categoryTag ? fetchArticlesByTag(categoryTag) : Promise.resolve([] as DevToArticle[]),
    ]);

    // Deduplicate
    const seen = new Set<number>();
    const articles = [...byTool, ...byCategory].filter((a) => {
      if (seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    });

    const totalReactions = articles.reduce((s, a) => s + a.positiveReactionsCount, 0);
    const dates = articles.map((a) => a.publishedAt).filter(Boolean).sort();
    const latestPublishedAt = dates[dates.length - 1] ?? null;

    return {
      articles,
      derived: { totalArticles: articles.length, totalReactions, latestPublishedAt },
    };
  });
}
