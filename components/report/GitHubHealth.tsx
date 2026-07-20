// GitHubHealth — module card for GitHub Health Score (weight: 25%)
// Displays: star count + velocity, forks, contributors, commit activity,
//           PR merge time, issue response time, release frequency,
//           README quality score, Discussions health (if enabled),
//           Cross-repo mentions summary.
//
// Charts: <StarHistory> (area), <CommitActivity> (heatmap)
// TODO: implement all metric cells, README quality badge, discussions panel

import type { GitHubHealthData, ModuleScore } from "@/lib/types";
import { ModuleCard } from "./ModuleCard";

interface GitHubHealthProps {
  data: GitHubHealthData;
  score: ModuleScore;
}

export function GitHubHealth({ data, score }: GitHubHealthProps) {
  const { repo, derived } = data;

  return (
    <ModuleCard score={score} id="github">
      {/* Key metrics grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Metric label="Stars" value={repo.stars.toLocaleString()} />
        <Metric label="Forks" value={repo.forks.toLocaleString()} />
        <Metric label="Contributors" value={derived.contributorCount.toString()} />
        <Metric label="Community commits" value={`${Math.round(derived.communityCommitPct)}%`} />
        <Metric label="Median PR merge" value={formatHours(derived.medianPrMergeTimeHours)} />
        <Metric label="Median issue age" value={formatHours(derived.medianIssueAgeHours)} />
        <Metric label="Release cadence" value={formatDays(derived.releaseFrequencyDays)} />
        <Metric label="Language" value={repo.language ?? "—"} />
      </div>

      {/* TODO: <StarHistory timestamps={data.stargazerTimestamps} /> */}
      {/* TODO: <CommitActivity weeks={data.commitActivity} /> */}
      {/* TODO: Cross-repo mentions panel */}
    </ModuleCard>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function formatHours(hours: number | null): string {
  if (hours === null) return "—";
  if (hours < 24) return `${Math.round(hours)}h`;
  return `${Math.round(hours / 24)}d`;
}

function formatDays(days: number | null): string {
  if (days === null) return "—";
  if (days < 14) return `${Math.round(days)}d`;
  if (days < 60) return `${Math.round(days / 7)}w`;
  return `${Math.round(days / 30)}mo`;
}
