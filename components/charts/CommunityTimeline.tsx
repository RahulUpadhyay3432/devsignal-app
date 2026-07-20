// CommunityTimeline — multi-platform mention timeline
// Recharts LineChart or AreaChart showing mention counts per platform
// over the last 12 months, with one series per platform:
//   HN stories, SO questions, Reddit posts (optional), Dev.to articles.
//
// Helps visualize "community momentum" — are mentions growing or declining?
//
// TODO: implement — bucket all mentions by month across platforms,
//       render multi-series line chart with platform legend

"use client";

import type { CommunityBuzzData } from "@/lib/types";

interface CommunityTimelineProps {
  data: CommunityBuzzData;
  height?: number;
}

export function CommunityTimeline({ data, height = 240 }: CommunityTimelineProps) {
  void data;

  return (
    <div
      style={{ height }}
      className="w-full flex items-center justify-center border-2 border-dashed border-muted rounded-lg text-muted-foreground text-sm"
    >
      CommunityTimeline — multi-series line chart (HN / SO / Reddit / Dev.to)
    </div>
  );
}
