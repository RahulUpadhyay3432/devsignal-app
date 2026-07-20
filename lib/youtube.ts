// YouTube Data API v3 client
// 10,000 units/day free. Search = 100 units. videos.list = 1 unit.
// Per report budget: ~201 units (2 searches + 1 batch stats call)
// Module: Content Landscape

import { withCache, cacheKey, TTL } from "./cache";
import type { YouTubeData, YouTubeVideo } from "./types";
import { fetchWithRetry } from "./fetch-retry";

const YT = "https://www.googleapis.com/youtube/v3";

async function ytFetch<T>(path: string, params: URLSearchParams, apiKey: string): Promise<T | null> {
  params.set("key", apiKey);
  try {
    const res = await fetchWithRetry(`${YT}${path}?${params}`);
    if (!res.ok) return null;
    return res.json();
  } catch { return null; }
}

interface YTSearchItem {
  id: { videoId: string };
  snippet: { title: string; channelTitle: string; publishedAt: string; thumbnails: { medium?: { url: string } } };
}

interface YTStatsItem {
  id: string;
  statistics: { viewCount?: string; likeCount?: string; commentCount?: string };
}

async function fetchVideoStats(
  videoIds: string[],
  apiKey: string
): Promise<Map<string, { views: number; likes: number; comments: number }>> {
  if (videoIds.length === 0) return new Map();

  const data = await ytFetch<{ items: YTStatsItem[] }>(
    "/videos",
    new URLSearchParams({ part: "statistics", id: videoIds.join(",") }),
    apiKey
  );

  const map = new Map<string, { views: number; likes: number; comments: number }>();
  (data?.items ?? []).forEach((item) => {
    map.set(item.id, {
      views:    parseInt(item.statistics.viewCount ?? "0"),
      likes:    parseInt(item.statistics.likeCount ?? "0"),
      comments: parseInt(item.statistics.commentCount ?? "0"),
    });
  });
  return map;
}

async function searchVideos(query: string, order: "viewCount" | "date", apiKey: string): Promise<YTSearchItem[]> {
  const data = await ytFetch<{ items: YTSearchItem[] }>(
    "/search",
    new URLSearchParams({ part: "snippet", q: query, type: "video", maxResults: "10", order }),
    apiKey
  );
  return data?.items ?? [];
}

export async function fetchYouTubeData(toolName: string, apiKey: string): Promise<YouTubeData> {
  const key = cacheKey("yt", toolName);
  return withCache(key, TTL.YOUTUBE, async () => {
    const [tutorials, recent] = await Promise.all([
      searchVideos(`${toolName} tutorial`, "viewCount", apiKey),
      searchVideos(toolName, "date", apiKey),
    ]);

    // Fetch stats for all unique video IDs
    const allIds = [...new Set([...tutorials, ...recent].map((v) => v.id.videoId))];
    const stats = await fetchVideoStats(allIds, apiKey);

    function mapVideo(item: YTSearchItem): YouTubeVideo {
      const s = stats.get(item.id.videoId);
      return {
        videoId:      item.id.videoId,
        title:        item.snippet.title,
        channelTitle: item.snippet.channelTitle,
        publishedAt:  item.snippet.publishedAt,
        viewCount:    s?.views ?? 0,
        likeCount:    s?.likes ?? 0,
        commentCount: s?.comments ?? 0,
        thumbnailUrl: item.snippet.thumbnails.medium?.url ?? "",
      };
    }

    const tutorialVideos = tutorials.map(mapVideo).sort((a, b) => b.viewCount - a.viewCount);
    const recentVideos   = recent.map(mapVideo).sort((a, b) =>
      new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    );

    const totalViews = tutorialVideos.reduce((s, v) => s + v.viewCount, 0);

    // Top creators by total view count
    const creatorMap = new Map<string, number>();
    tutorialVideos.forEach((v) => {
      creatorMap.set(v.channelTitle, (creatorMap.get(v.channelTitle) ?? 0) + v.viewCount);
    });
    const topCreators = Array.from(creatorMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([channel, views]) => ({ channel, totalViews: views }));

    const latestVideoDate = recentVideos[0]?.publishedAt ?? null;

    return {
      tutorials: tutorialVideos,
      recentVideos,
      derived: {
        totalVideos:     tutorialVideos.length,
        totalViews,
        latestVideoDate,
        avgViewsPerVideo: tutorialVideos.length > 0 ? Math.round(totalViews / tutorialVideos.length) : 0,
        topCreators,
      },
      enabled: true,
    };
  });
}
