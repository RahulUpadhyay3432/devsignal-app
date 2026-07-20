// CommitActivity — weekly commit heatmap
// Visualizes 52-week commit activity as a GitHub-style contribution heatmap
// (or optionally a Recharts BarChart if heatmap is complex to implement).
// Data source: /repos/{owner}/{repo}/stats/commit_activity
//
// Color scale: 0 commits = lightest, higher = darker primary color.
//
// TODO: decide between custom SVG heatmap vs Recharts BarChart,
//       implement color scale, week labels, tooltip with exact count

"use client";

import type { CommitActivity } from "@/lib/types";

interface CommitActivityProps {
  weeks: CommitActivity[];
  height?: number;
}

export function CommitActivity({ weeks, height = 120 }: CommitActivityProps) {
  void weeks;

  return (
    <div
      style={{ height }}
      className="w-full flex items-center justify-center border-2 border-dashed border-muted rounded-lg text-muted-foreground text-sm"
    >
      CommitActivity heatmap — 52 weeks
    </div>
  );
}
