// npm Registry API client
// Downloads: api.npmjs.org  Metadata: registry.npmjs.org
// Auth: none  Rate limit: none documented — cache aggressively
// Module: Package Adoption

import { withCache, cacheKey, TTL } from "./cache";
import type { NpmData, NpmDownloadPoint } from "./types";
import { fetchWithRetry } from "./fetch-retry";

const DL_API  = "https://api.npmjs.org/downloads";
const REG_API = "https://registry.npmjs.org";

async function dlFetch(path: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchWithRetry(`${DL_API}${path}`, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    return res.json();
  } catch { return null; }
}

// npm's range API accepts max 18-month windows — chunk for older packages
async function fetchTimeSeries(pkg: string, createdAt: string): Promise<NpmDownloadPoint[]> {
  const created = new Date(createdAt);
  const now     = new Date();
  const points: NpmDownloadPoint[] = [];

  let start = created < new Date(now.getTime() - 365 * 2 * 86_400_000)
    ? new Date(now.getTime() - 365 * 2 * 86_400_000)
    : created;

  while (start < now) {
    const end = new Date(Math.min(start.getTime() + 540 * 86_400_000, now.getTime())); // 18-month windows
    const fmt  = (d: Date) => d.toISOString().slice(0, 10);
    const data = await dlFetch(`/range/${fmt(start)}:${fmt(end)}/${encodeURIComponent(pkg)}`);
    if (data?.downloads && Array.isArray(data.downloads)) {
      (data.downloads as { day: string; downloads: number }[]).forEach((p) =>
        points.push({ day: p.day, downloads: p.downloads })
      );
    }
    start = new Date(end.getTime() + 86_400_000);
  }

  return points;
}

// Week-over-week download growth % from the download time series (last 7 days vs the
// prior 7). Null when there is not enough series or the prior week was zero. Mirrors the
// calc in lib/scoring.ts computePackageScore so the read and the scorecard agree.
export function npmWowGrowthPct(timeSeries: NpmDownloadPoint[]): number | null {
  if (!timeSeries || timeSeries.length < 14) return null;
  const recent7 = timeSeries.slice(-7).reduce((s, p) => s + p.downloads, 0);
  const prior7 = timeSeries.slice(-14, -7).reduce((s, p) => s + p.downloads, 0);
  if (prior7 <= 0) return null;
  return ((recent7 - prior7) / prior7) * 100;
}

export async function fetchNpmData(packageName: string): Promise<NpmData> {
  const key = cacheKey("npm", packageName);
  return withCache(key, TTL.NPM, async () => {
    const [weekly, monthly, meta] = await Promise.all([
      dlFetch(`/point/last-week/${encodeURIComponent(packageName)}`),
      dlFetch(`/point/last-month/${encodeURIComponent(packageName)}`),
      fetch(`${REG_API}/${encodeURIComponent(packageName)}`, { headers: { Accept: "application/json" } })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);

    if (!weekly && !meta) {
      // Package doesn't exist
      return {
        packageName,
        weeklyDownloads: 0,
        monthlyDownloads: 0,
        downloadTimeSeries: [],
        latestVersion: null,
        totalVersions: 0,
        maintainers: [],
        dependencyCount: 0,
        enabled: false,
      };
    }

    const createdAt = meta?.time?.created ?? new Date().toISOString();
    const timeSeries = await fetchTimeSeries(packageName, String(createdAt));

    const latestVersion = meta?.["dist-tags"]?.latest ?? null;
    const versions = meta?.versions ? Object.keys(meta.versions) : [];
    const maintainers = (meta?.maintainers ?? []).map((m: { name: string }) => m.name);
    const latestDeps = latestVersion && meta?.versions?.[latestVersion]?.dependencies
      ? Object.keys(meta.versions[latestVersion].dependencies).length
      : 0;

    return {
      packageName,
      weeklyDownloads:    (weekly?.downloads as number) ?? 0,
      monthlyDownloads:   (monthly?.downloads as number) ?? 0,
      downloadTimeSeries: timeSeries,
      latestVersion,
      totalVersions:      versions.length,
      maintainers,
      dependencyCount:    latestDeps,
      enabled:            true,
    };
  });
}
