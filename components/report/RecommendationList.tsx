// RecommendationList — prioritized GTM action items from LLM Call 2
// Each recommendation has: priority rank, action, expected impact,
//                          effort (low/medium/high), timeline.
//
// Layout: numbered list sorted by priority, with effort + timeline chips.
// TODO: implement sortable/filterable table, effort color coding,
//       "mark done" checkbox for session persistence

import type { Recommendation } from "@/lib/types";

interface RecommendationListProps {
  recommendations: Recommendation[];
}

const EFFORT_COLORS: Record<string, string> = {
  low: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
  medium: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
  high: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
};

export function RecommendationList({ recommendations }: RecommendationListProps) {
  const sorted = [...recommendations].sort((a, b) => a.priority - b.priority);

  return (
    <section className="rounded-xl border bg-card p-6 space-y-4">
      <h2 className="text-xl font-semibold">Recommended Actions</h2>
      <ol className="space-y-4">
        {sorted.map((rec) => (
          <li key={rec.priority} className="flex gap-4">
            {/* Priority number */}
            <div className="flex-shrink-0 w-7 h-7 rounded-full bg-primary text-primary-foreground text-sm font-bold flex items-center justify-center">
              {rec.priority}
            </div>
            <div className="space-y-1.5 flex-1">
              <p className="font-medium text-sm">{rec.action}</p>
              <p className="text-xs text-muted-foreground">{rec.expectedImpact}</p>
              <div className="flex gap-2">
                <span className={`text-xs px-2 py-0.5 rounded-full ${EFFORT_COLORS[rec.effort]}`}>
                  {rec.effort} effort
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                  {rec.timeline}
                </span>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
