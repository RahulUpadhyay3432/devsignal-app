// StarHistory — GitHub star trend chart
// Recharts AreaChart showing cumulative star count over time.
// Data source: stargazer timestamps from /api/github/health
//              (GitHub stargazer pagination with star timestamps header)
//
// X-axis: date, Y-axis: cumulative star count
// Tooltip shows date + total stars on that day.
//
// TODO: implement with Recharts AreaChart, ResponsiveContainer
//       Derive cumulative series from sorted timestamp array

"use client";

// Recharts imports (uncomment when implementing):
// import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";

interface StarHistoryProps {
  /** ISO timestamp strings of when each star was given */
  timestamps: string[];
  height?: number;
}

export function StarHistory({ timestamps, height = 200 }: StarHistoryProps) {
  // TODO: bucket timestamps by week, compute cumulative series
  void timestamps;

  return (
    <div
      style={{ height }}
      className="w-full flex items-center justify-center border-2 border-dashed border-muted rounded-lg text-muted-foreground text-sm"
    >
      StarHistory chart — Recharts AreaChart
    </div>
  );
}
