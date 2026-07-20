// ModuleCard — reusable wrapper for each module section on the report page
// Shows: module name, score badge, score bar, expandable sub-score breakdown.
// Used by GitHubHealth, CommunityBuzz, ContentLandscape, PackageAdoption, SearchVisibility.
//
// TODO: implement sub-score table with hover tooltips for evidence

import type { ModuleScore } from "@/lib/types";

interface ModuleCardProps {
  score: ModuleScore;
  children: React.ReactNode;
  id?: string; // HTML anchor for jump links from ScoreCard
}

export function ModuleCard({ score, children, id }: ModuleCardProps) {
  const pct = Math.round(score.score);

  return (
    <section id={id} className="rounded-xl border bg-card p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold capitalize">{score.module.replace("-", " ")} Health</h2>
        <div className="flex items-center gap-3">
          <div className="text-3xl font-black tabular-nums">{pct}</div>
          <div className="text-sm font-medium px-2 py-0.5 rounded-full bg-muted">{score.grade}</div>
        </div>
      </div>

      {/* Score bar */}
      <div className="h-2 rounded-full bg-muted overflow-hidden">
        <div
          className="h-full rounded-full bg-primary transition-all duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Module-specific content */}
      {children}

      {/* Sub-score breakdown */}
      {score.subScores.length > 0 && (
        <details className="mt-2">
          <summary className="text-sm text-muted-foreground cursor-pointer select-none">
            Score breakdown
          </summary>
          <div className="mt-3 space-y-2">
            {score.subScores.map((sub) => (
              <div key={sub.label} className="flex items-center gap-3 text-sm">
                <span className="w-48 text-muted-foreground truncate">{sub.label}</span>
                <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary/60"
                    style={{ width: `${sub.value}%` }}
                  />
                </div>
                <span className="tabular-nums w-8 text-right">{sub.value}</span>
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
