// YouTube video search for the read pipeline.
// Priority: YouTube Data API v3 (YOUTUBE_API_KEY) → Serper site:youtube.com → empty.
// Signal: tutorial/content coverage — absence means no video presence.

import { serperSearch } from "@/lib/providers/serper";
import type { RawMention } from "./mentions";

export async function fetchYouTube(query: string, serperKey?: string, youtubeKey?: string): Promise<RawMention[]> {
  if (youtubeKey) {
    try {
      const params = new URLSearchParams({
        part: "snippet",
        q: query,
        type: "video",
        maxResults: "5",
        key: youtubeKey,
      });
      const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`, {
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) throw new Error(`YouTube API ${res.status}`);
      const data = await res.json() as {
        items?: { id: { videoId: string }; snippet: { title: string; publishedAt: string } }[];
      };
      return (data.items ?? []).slice(0, 4).map((item) => ({
        source: "YouTube",
        url: `https://www.youtube.com/watch?v=${item.id.videoId}`,
        text: item.snippet.title,
        date: item.snippet.publishedAt.slice(0, 10),
      }));
    } catch {
      // fall through to Serper
    }
  }

  if (serperKey) {
    try {
      const res = await serperSearch(`site:youtube.com ${query}`, serperKey, { num: 5 });
      return (res.organic ?? []).slice(0, 4).map((r) => ({
        source: "YouTube",
        url: r.link,
        text: r.title,
        date: r.date ?? "",
      }));
    } catch {
      return [];
    }
  }

  return [];
}
