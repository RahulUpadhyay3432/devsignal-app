// dev.to mention search.
// Primary: Serper site:dev.to (requires key).
// Fallback: dev.to internal search endpoint (free, no auth, rate-limited).

import { serperSearch } from "@/lib/providers/serper";
import type { RawMention } from "./mentions";

export async function fetchDevTo(toolName: string, serperKey?: string): Promise<RawMention[]> {
  if (serperKey) {
    try {
      const res = await serperSearch(`site:dev.to "${toolName}"`, serperKey, { num: 5 });
      return (res.organic ?? []).slice(0, 4).map((r) => ({
        source: "dev.to",
        url: r.link,
        text: r.snippet || r.title,
        date: r.date ?? "",
      }));
    } catch {
      return [];
    }
  }

  // Free fallback via dev.to's internal search
  try {
    const url = `https://dev.to/search/feed_content?search_fields=title,body_markdown&per_page=5&q=${encodeURIComponent(toolName)}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      headers: { "User-Agent": "DevSignal/1.0" },
    });
    if (!res.ok) return [];
    const data = await res.json() as { result?: { title: string; path: string; published_at?: string }[] };
    return (data.result ?? []).slice(0, 4).map((r) => ({
      source: "dev.to",
      url: `https://dev.to${r.path}`,
      text: r.title,
      date: r.published_at?.slice(0, 10) ?? "",
    }));
  } catch {
    return [];
  }
}
