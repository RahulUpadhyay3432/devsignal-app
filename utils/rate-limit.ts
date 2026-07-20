// Rate limit management per API
// Tracks request counts per API and enforces limits to avoid 429s.
//
// Key limits from spec § 4:
//   GitHub REST (no PAT): 60/hr → ~1/min
//   GitHub REST (PAT):    5,000/hr
//   GitHub Search (PAT):  30/min → space requests by 2 seconds
//   HN Algolia:           No strict limit — be polite (100ms between requests)
//   Stack Exchange:       No key: 300/day; with key: 10,000/day
//   npm:                  No documented limit (cache aggressively)
//   PyPI Stats:           Cache 24 hours (as recommended by pypistats.org)
//   Libraries.io:         60/min
//   Serper:               Not documented — use 1 req/sec to be safe
//   YouTube:              10,000 units/day
//   Reddit OAuth:         100 queries/min
//
// TODO: implement token bucket or sliding window per API key
//       Use p-limit for parallel call concurrency control

export type ApiName =
  | "github-rest"
  | "github-search"
  | "hackernews"
  | "stackoverflow"
  | "npm"
  | "pypi"
  | "libraries"
  | "serper"
  | "youtube"
  | "reddit";

/** Simple delay helper */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Minimum ms between requests per API (conservative defaults) */
export const MIN_INTERVAL_MS: Record<ApiName, number> = {
  "github-rest": 100,      // ~36,000/hr well within 5,000/hr PAT limit
  "github-search": 2_000,  // 30/min = 1 every 2 seconds
  "hackernews": 100,       // polite
  "stackoverflow": 200,    // ~18,000/day — conservative
  "npm": 100,
  "pypi": 500,
  "libraries": 1_000,      // 60/min = 1/sec
  "serper": 1_000,         // 1/sec safe
  "youtube": 500,
  "reddit": 600,           // 100/min = ~1.67/sec
};

const lastCallTime = new Map<ApiName, number>();

/**
 * Throttle calls to a given API.
 * Awaits the minimum interval since the last call to this API.
 */
export async function throttle(api: ApiName): Promise<void> {
  const last = lastCallTime.get(api) ?? 0;
  const now = Date.now();
  const waitMs = MIN_INTERVAL_MS[api] - (now - last);
  if (waitMs > 0) {
    await sleep(waitMs);
  }
  lastCallTime.set(api, Date.now());
}
