// ScoreRadar — 5-module GTM score radar chart
// Recharts RadarChart showing scores for all 5 modules:
//   GitHub Health, Community Buzz, Content Landscape,
//   Package Adoption, Search Visibility.
//
// Used in the ScoreCard hero section.
// Each axis is 0-100; the polygon fills based on the weighted module score.
//
// TODO: implement with Recharts Radar, RadarChart, PolarGrid,
//       PolarAngleAxis, ResponsiveContainer

"use client";

import type { GTMScore } from "@/lib/types";

interface ScoreRadarProps {
  score: GTMScore;
  height?: number;
}

export function ScoreRadar({ score, height = 280 }: ScoreRadarProps) {
  void score;

  return (
    <div
      style={{ height }}
      className="w-full flex items-center justify-center border-2 border-dashed border-muted rounded-lg text-muted-foreground text-sm"
    >
      ScoreRadar — Recharts RadarChart (5 modules)
    </div>
  );
}
