// PackageAdoption — module card for Package Adoption Score (weight: 15%)
// Shows npm or PyPI download metrics (whichever applies), Libraries.io
// sourcerank + dependents, and GitHub dependency search results.
//
// Layout:
//   - Weekly + monthly download counts with WoW % change
//   - Libraries.io sourcerank badge + dependents count
//   - GitHub repos that reference the package in their manifest file
//
// Chart: <DownloadTrend> (line chart of daily/weekly downloads)
// TODO: implement WoW delta calculation, sourcerank badge styling

import type { PackageAdoptionData, ModuleScore } from "@/lib/types";
import { ModuleCard } from "./ModuleCard";

interface PackageAdoptionProps {
  data: PackageAdoptionData;
  score: ModuleScore;
}

export function PackageAdoption({ data, score }: PackageAdoptionProps) {
  const { npm, pypi, libraries } = data;
  const activePackage = npm.enabled ? "npm" : pypi.enabled ? "pypi" : null;

  return (
    <ModuleCard score={score} id="packages">
      {activePackage === null && (
        <p className="text-sm text-muted-foreground">
          No supported package registry detected for this repository.
        </p>
      )}

      {npm.enabled && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Metric label="Weekly downloads" value={npm.weeklyDownloads.toLocaleString()} />
          <Metric label="Monthly downloads" value={npm.monthlyDownloads.toLocaleString()} />
          <Metric label="Latest version" value={npm.latestVersion ?? "—"} />
          <Metric label="Total versions" value={npm.totalVersions.toString()} />
        </div>
      )}

      {pypi.enabled && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Metric label="Last week" value={pypi.lastWeek.toLocaleString()} />
          <Metric label="Last month" value={pypi.lastMonth.toLocaleString()} />
          <Metric label="Python 3 share" value={`${Math.round(pypi.python3Share)}%`} />
          <Metric label="Latest version" value={pypi.latestVersion ?? "—"} />
        </div>
      )}

      {libraries.enabled && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-4">
          <Metric label="Sourcerank" value={libraries.sourcerank.toString()} />
          <Metric label="Dependents" value={libraries.dependentsCount.toLocaleString()} />
          <Metric label="Dependent repos" value={libraries.dependentReposCount.toLocaleString()} />
        </div>
      )}

      {/* TODO: <DownloadTrend timeSeries={npm.enabled ? npm.downloadTimeSeries : pypi.downloadTimeSeries} /> */}
      {/* TODO: GitHub dependency repos list */}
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
