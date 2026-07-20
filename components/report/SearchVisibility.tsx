// SearchVisibility — module card for Search Visibility Score (weight: 20%)
// Powered by ~20 Serper.dev Google SERP queries.
// Only active when SERPER_API_KEY is configured.
//
// Shows:
//   - Primary keyword rank (position for the tool's own name)
//   - "Best {category}" list presence badge
//   - "{tool} vs" comparison presence
//   - Platform-specific content presence (Medium, Substack, etc.)
//   - Keyword ranking table: query → position (colored: green ≤3, yellow ≤10, red >10)
//
// TODO: implement keyword rank table with color coding, "not found" states

import type { SearchVisibilityData, ModuleScore } from "@/lib/types";
import { ModuleCard } from "./ModuleCard";

interface SearchVisibilityProps {
  data: SearchVisibilityData;
  score: ModuleScore;
}

export function SearchVisibility({ data, score }: SearchVisibilityProps) {
  const { derived, enabled } = data;

  if (!enabled) {
    return (
      <ModuleCard score={score} id="search">
        <p className="text-sm text-muted-foreground">
          Search visibility data requires a Serper.dev API key.{" "}
          <span className="underline cursor-pointer">Configure API keys</span>
        </p>
      </ModuleCard>
    );
  }

  return (
    <ModuleCard score={score} id="search">
      {/* Key signals */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Metric
          label="Primary keyword rank"
          value={derived.primaryKeywordRank !== null ? `#${derived.primaryKeywordRank}` : "Not found"}
        />
        <Metric
          label="Avg keyword rank"
          value={derived.avgSecondaryKeywordRank !== null ? `#${Math.round(derived.avgSecondaryKeywordRank)}` : "—"}
        />
        <Metric
          label={`"Best of" lists`}
          value={derived.appearsInBestOfLists ? `In ${derived.bestOfListCount} lists` : "Not found"}
        />
        <Metric
          label="Comparison pages"
          value={derived.appearsInVsComparisons ? "Found" : "Not found"}
        />
      </div>

      {/* Query result table */}
      {data.queries.length > 0 && (
        <div className="mt-4 space-y-1">
          <div className="text-sm font-medium">SERP results by query</div>
          <div className="text-xs text-muted-foreground space-y-1.5 max-h-64 overflow-y-auto">
            {data.queries.map((q) => (
              <div key={q.query} className="flex items-center gap-2">
                <RankBadge rank={q.toolRank} />
                <span className="truncate">{q.query}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </ModuleCard>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-sm font-semibold">{value}</div>
    </div>
  );
}

function RankBadge({ rank }: { rank: number | null }) {
  if (rank === null)
    return <span className="w-10 text-center text-xs rounded px-1 py-0.5 bg-muted text-muted-foreground">—</span>;
  if (rank <= 3)
    return <span className="w-10 text-center text-xs rounded px-1 py-0.5 bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">#{rank}</span>;
  if (rank <= 10)
    return <span className="w-10 text-center text-xs rounded px-1 py-0.5 bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400">#{rank}</span>;
  return <span className="w-10 text-center text-xs rounded px-1 py-0.5 bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">#{rank}</span>;
}
