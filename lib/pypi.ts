// PyPI Stats API client
// pypistats.org/api (no auth, cache 24h) + pypi.org/pypi/{pkg}/json
// Module: Package Adoption

import { withCache, cacheKey, TTL } from "./cache";
import type { PyPIData, PyPIDownloadPoint } from "./types";
import { fetchWithRetry } from "./fetch-retry";

const STATS = "https://pypistats.org/api";
const PYPI  = "https://pypi.org/pypi";

async function statsFetch(path: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchWithRetry(`${STATS}${path}`, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    return res.json();
  } catch { return null; }
}

export async function fetchPyPIData(packageName: string): Promise<PyPIData> {
  const key = cacheKey("pypi", packageName);
  return withCache(key, TTL.PYPI, async () => {
    const [recent, overall, pyMajor, meta] = await Promise.all([
      statsFetch(`/packages/${encodeURIComponent(packageName)}/recent`),
      statsFetch(`/packages/${encodeURIComponent(packageName)}/overall?mirrors=false`),
      statsFetch(`/packages/${encodeURIComponent(packageName)}/python_major`),
      fetch(`${PYPI}/${encodeURIComponent(packageName)}/json`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);

    if (!recent && !meta) {
      return {
        packageName, lastDay: 0, lastWeek: 0, lastMonth: 0,
        downloadTimeSeries: [], latestVersion: null, python3Share: 0, enabled: false,
      };
    }

    // Time series from 'overall' endpoint
    const timeSeries: PyPIDownloadPoint[] = [];
    if (overall?.data && Array.isArray(overall.data)) {
      (overall.data as { date: string; downloads: number }[]).forEach((d) =>
        timeSeries.push({ date: d.date, downloads: d.downloads })
      );
    }

    // Python 2 vs 3 split
    let python3Share = 100;
    if (pyMajor?.data && Array.isArray(pyMajor.data)) {
      const rows = pyMajor.data as { category: string; downloads: number }[];
      const total = rows.reduce((s, r) => s + r.downloads, 0);
      const py3   = rows.filter((r) => r.category === "3").reduce((s, r) => s + r.downloads, 0);
      python3Share = total > 0 ? Math.round((py3 / total) * 100) : 100;
    }

    return {
      packageName,
      lastDay:            (recent?.data as { last_day?: number })?.last_day ?? 0,
      lastWeek:           (recent?.data as { last_week?: number })?.last_week ?? 0,
      lastMonth:          (recent?.data as { last_month?: number })?.last_month ?? 0,
      downloadTimeSeries: timeSeries,
      latestVersion:      meta?.info?.version ?? null,
      python3Share,
      enabled:            true,
    };
  });
}
