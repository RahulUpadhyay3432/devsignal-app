// ContentMap — content platform distribution chart
// Recharts RadarChart or horizontal BarChart showing "where developers
// find you" across all content platforms.
//
// Platforms (outer ring of radar or bars):
//   YouTube, Medium, Substack, Hashnode, Dev.to, freeCodeCamp,
//   Kaggle, Stack Overflow, Hacker News, Reddit, GitHub, Product Hunt.
//
// Each axis/bar = normalized content count for that platform.
// Makes it immediately obvious which platforms have coverage vs gaps.
//
// TODO: decide radar vs bar (bar is simpler to read with many categories),
//       normalize values across platforms, add gap highlighting

"use client";

import type { ContentLandscapeData, CommunityBuzzData } from "@/lib/types";

interface ContentMapProps {
  content: ContentLandscapeData;
  community: CommunityBuzzData;
  height?: number;
}

export function ContentMap({ content, community, height = 320 }: ContentMapProps) {
  void content; void community;

  return (
    <div
      style={{ height }}
      className="w-full flex items-center justify-center border-2 border-dashed border-muted rounded-lg text-muted-foreground text-sm"
    >
      ContentMap — Recharts RadarChart or BarChart
    </div>
  );
}
