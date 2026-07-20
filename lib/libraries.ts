// Libraries.io API client
// Endpoint: https://libraries.io/api  Auth: free API key (60 req/min)
// Module: Package Adoption enrichment

import { withCache, cacheKey, TTL } from "./cache";
import type { LibrariesIoData } from "./types";
import { fetchWithRetry } from "./fetch-retry";

const LIBIO = "https://libraries.io/api";

export async function fetchLibrariesIoData(
  platform: string,
  packageName: string,
  apiKey: string
): Promise<LibrariesIoData> {
  const key = cacheKey("libraries", platform, packageName);
  return withCache(key, TTL.LIBRARIES, async () => {
    const url = `${LIBIO}/${platform}/${encodeURIComponent(packageName)}?api_key=${apiKey}`;
    try {
      const res = await fetchWithRetry(url, { headers: { Accept: "application/json" } });
      if (!res.ok) {
        return emptyData(platform, packageName, true);
      }
      const d = await res.json();
      return {
        platform,
        packageName,
        dependentsCount:           d.dependents_count ?? 0,
        dependentReposCount:       d.dependent_repos_count ?? 0,
        sourcerank:                d.rank ?? 0,
        latestReleaseNumber:       d.latest_release_number ?? null,
        latestReleasePublishedAt:  d.latest_release_published_at ?? null,
        repositoryUrl:             d.repository_url ?? null,
        keywords:                  d.keywords ?? [],
        enabled:                   true,
      };
    } catch {
      return emptyData(platform, packageName, true);
    }
  });
}

function emptyData(platform: string, packageName: string, enabled: boolean): LibrariesIoData {
  return {
    platform, packageName,
    dependentsCount: 0, dependentReposCount: 0, sourcerank: 0,
    latestReleaseNumber: null, latestReleasePublishedAt: null,
    repositoryUrl: null, keywords: [], enabled,
  };
}
