// DownloadTrend — package download trend chart
// Recharts LineChart showing daily/weekly download counts over time.
// Data source: npm download range API or PyPI stats overall API.
//
// X-axis: date, Y-axis: download count
// Shows week-over-week growth annotation if available.
//
// TODO: implement with Recharts LineChart + reference lines for notable events

"use client";

import type { NpmDownloadPoint, PyPIDownloadPoint } from "@/lib/types";

interface DownloadTrendProps {
  data: NpmDownloadPoint[] | PyPIDownloadPoint[];
  packageName: string;
  height?: number;
}

export function DownloadTrend({ data, packageName, height = 200 }: DownloadTrendProps) {
  void data;

  return (
    <div
      style={{ height }}
      className="w-full flex items-center justify-center border-2 border-dashed border-muted rounded-lg text-muted-foreground text-sm"
    >
      DownloadTrend — {packageName} — Recharts LineChart
    </div>
  );
}
