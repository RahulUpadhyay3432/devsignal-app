// ScoreCard — hero section of the report page
// Displays the composite GTM score, letter grade, executive summary,
// and the 5-module radar chart.
//
// Layout:
//   Left: large composite score number + grade badge + grade label
//   Right: <ScoreRadar> — radar of the 5 module scores
//   Below: executive summary paragraph (1-3 sentences from LLM)
//          + 5 module score mini-cards (clickable → jump to section)
//
// TODO: implement with shadcn Card + <ScoreRadar />

import type { GTMScore, CrossSignalAnalysis } from "@/lib/types";

interface ScoreCardProps {
  score: GTMScore;
  analysis: CrossSignalAnalysis;
}

export function ScoreCard({ score, analysis }: ScoreCardProps) {
  return (
    <div className="rounded-xl border bg-card p-6 space-y-4">
      <div className="flex items-start justify-between gap-6">
        {/* Composite score */}
        <div className="space-y-1">
          <div className="text-7xl font-black tabular-nums">{score.composite}</div>
          <div className="text-2xl font-bold text-muted-foreground">/ 100</div>
          <div className="text-lg font-semibold">{score.grade}</div>
          {/* TODO: grade label ("Firing on most cylinders" etc.) */}
        </div>
        {/* TODO: <ScoreRadar modules={score.modules} /> */}
        <div className="flex-1 h-48 border-2 border-dashed border-muted rounded-lg flex items-center justify-center text-muted-foreground text-sm">
          ScoreRadar chart
        </div>
      </div>

      {/* Executive summary */}
      <p className="text-muted-foreground leading-relaxed">{analysis.executiveSummary}</p>

      {/* Module mini-cards */}
      <div className="grid grid-cols-5 gap-3">
        {Object.values(score.modules).map((mod) => (
          <div key={mod.module} className="rounded-lg border p-3 space-y-1 cursor-pointer hover:bg-muted/50 transition-colors">
            <div className="text-2xl font-bold tabular-nums">{Math.round(mod.score)}</div>
            <div className="text-xs text-muted-foreground capitalize">{mod.module}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
